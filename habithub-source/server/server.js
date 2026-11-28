require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { User, Habit, CheckIn } = require('./models');

const JWT_SECRET = process.env.JWT_SECRET || 'habithub_access_secret';
const REFRESH_SECRET = process.env.REFRESH_SECRET || 'habithub_refresh_secret';
const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || 'admin@habithub.com').toLowerCase();

const app = express();
app.use(cors());
app.use(express.json());

// Netlify function path normalisation: always end up with /api/...
app.use((req, res, next) => {
  req.url = req.url.replace(/^\/\.netlify\/functions\/api/, '');
  if (!req.url.startsWith('/api')) req.url = '/api' + req.url;
  next();
});

// Lazy, cached Mongo connection (works for serverless + normal server)
let dbPromise;
const connectDB = () =>
  dbPromise || (dbPromise = mongoose.connect(process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/habithub', { serverSelectionTimeoutMS: 8000 }));
app.use(async (req, res, next) => {
  try { await connectDB(); next(); }
  catch (e) { dbPromise = null; res.status(500).json({ message: 'Database connection failed. Check MONGO_URI. (' + e.message + ')' }); }
});

/* ---------- date helpers (UTC, YYYY-MM-DD strings) ---------- */
const fmt = (d) => d.toISOString().slice(0, 10);
const today = () => fmt(new Date());
const addDays = (s, n) => { const d = new Date(s + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return fmt(d); };
const weekStart = (s) => { const d = new Date(s + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return fmt(d); };
const daysBetween = (a, b) => Math.round((new Date(b) - new Date(a)) / 86400000);

/* ---------- streak calculation ---------- */
function streaks(habit, dates) {
  let units, step, cur;
  if (habit.frequency === 'weekly') {
    const c = {};
    dates.forEach((d) => { const w = weekStart(d); c[w] = (c[w] || 0) + 1; });
    units = Object.keys(c).filter((w) => c[w] >= habit.target).sort();
    step = 7; cur = weekStart(today());
  } else {
    units = [...new Set(dates)].sort();
    step = 1; cur = today();
  }
  let longest = 0, run = 0, prev = null;
  for (const u of units) {
    run = prev && addDays(prev, step) === u ? run + 1 : 1;
    longest = Math.max(longest, run);
    prev = u;
  }
  const set = new Set(units);
  let p = set.has(cur) ? cur : addDays(cur, -step);
  let current = 0;
  while (set.has(p)) { current++; p = addDays(p, -step); }
  return { current, longest };
}

/* ---------- auth ---------- */
const makeTokens = (u) => ({
  accessToken: jwt.sign({ id: u._id, role: u.role }, JWT_SECRET, { expiresIn: '15m' }),
  refreshToken: jwt.sign({ id: u._id }, REFRESH_SECRET, { expiresIn: '7d' }),
});
const safeUser = (u) => ({ id: u._id, name: u.name, email: u.email, role: u.role });

const auth = (req, res, next) => {
  try {
    req.user = jwt.verify((req.headers.authorization || '').replace('Bearer ', ''), JWT_SECRET);
    next();
  } catch { res.status(401).json({ message: 'Unauthorized' }); }
};
const adminOnly = (req, res, next) =>
  req.user.role === 'admin' ? next() : res.status(403).json({ message: 'Admin only' });

const wrap = (fn) => (req, res) => fn(req, res).catch((e) => {
  console.error(e);
  res.status(500).json({ message: e.message });
});

app.post('/api/auth/register', wrap(async (req, res) => {
  const { name, email, password } = req.body;
  if (!name || !email || !password || password.length < 6)
    return res.status(400).json({ message: 'Name, email and password (min 6 chars) required' });
  if (await User.findOne({ email: email.toLowerCase() }))
    return res.status(409).json({ message: 'Email already registered' });
  const user = await User.create({
    name, email,
    password: await bcrypt.hash(password, 10),
    role: email.toLowerCase() === ADMIN_EMAIL ? 'admin' : 'user',
  });
  const tokens = makeTokens(user);
  user.refreshToken = tokens.refreshToken;
  await user.save();
  res.status(201).json({ user: safeUser(user), ...tokens });
}));

app.post('/api/auth/login', wrap(async (req, res) => {
  const { email, password } = req.body;
  const user = await User.findOne({ email: (email || '').toLowerCase() });
  if (!user || !(await bcrypt.compare(password || '', user.password)))
    return res.status(401).json({ message: 'Invalid email or password' });
  const tokens = makeTokens(user);
  user.refreshToken = tokens.refreshToken;
  await user.save();
  res.json({ user: safeUser(user), ...tokens });
}));

app.post('/api/auth/refresh', wrap(async (req, res) => {
  try {
    const { refreshToken } = req.body;
    const { id } = jwt.verify(refreshToken, REFRESH_SECRET);
    const user = await User.findById(id);
    if (!user || user.refreshToken !== refreshToken) throw new Error('bad token');
    const tokens = makeTokens(user);
    user.refreshToken = tokens.refreshToken;
    await user.save();
    res.json(tokens);
  } catch { res.status(401).json({ message: 'Invalid refresh token' }); }
}));

app.post('/api/auth/logout', auth, wrap(async (req, res) => {
  await User.findByIdAndUpdate(req.user.id, { refreshToken: null });
  res.json({ message: 'Logged out' });
}));

/* ---------- habits CRUD ---------- */
const cleanHabit = (b) => {
  const frequency = b.frequency === 'weekly' ? 'weekly' : 'daily';
  const target = frequency === 'daily' ? 1 : Math.min(7, Math.max(1, Number(b.target) || 1));
  return { title: (b.title || '').trim(), frequency, target };
};

app.get('/api/habits', auth, wrap(async (req, res) => {
  const habits = await Habit.find({ user: req.user.id }).sort({ createdAt: -1 });
  const checks = await CheckIn.find({ user: req.user.id });
  const by = {};
  checks.forEach((c) => { (by[c.habit] = by[c.habit] || []).push(c.date); });
  res.json(habits.map((h) => {
    const dates = by[h._id] || [];
    return { ...h.toObject(), ...streaks(h, dates), doneToday: dates.includes(today()), totalCheckIns: dates.length };
  }));
}));

app.post('/api/habits', auth, wrap(async (req, res) => {
  const data = cleanHabit(req.body);
  if (!data.title) return res.status(400).json({ message: 'Title required' });
  res.status(201).json(await Habit.create({ ...data, user: req.user.id }));
}));

app.put('/api/habits/:id', auth, wrap(async (req, res) => {
  const data = cleanHabit(req.body);
  if (!data.title) return res.status(400).json({ message: 'Title required' });
  const h = await Habit.findOneAndUpdate({ _id: req.params.id, user: req.user.id }, data, { new: true });
  h ? res.json(h) : res.status(404).json({ message: 'Habit not found' });
}));

app.delete('/api/habits/:id', auth, wrap(async (req, res) => {
  const h = await Habit.findOneAndDelete({ _id: req.params.id, user: req.user.id });
  if (!h) return res.status(404).json({ message: 'Habit not found' });
  await CheckIn.deleteMany({ habit: h._id });
  res.json({ message: 'Deleted' });
}));

/* ---------- check-ins ---------- */
app.post('/api/habits/:id/checkin', auth, wrap(async (req, res) => {
  const h = await Habit.findOne({ _id: req.params.id, user: req.user.id });
  if (!h) return res.status(404).json({ message: 'Habit not found' });
  try {
    await CheckIn.create({ user: req.user.id, habit: h._id, date: today() });
    res.status(201).json({ message: 'Checked in' });
  } catch (e) {
    if (e.code === 11000) return res.status(409).json({ message: 'Already checked in today' });
    throw e;
  }
}));

app.delete('/api/habits/:id/checkin', auth, wrap(async (req, res) => {
  await CheckIn.deleteOne({ habit: req.params.id, user: req.user.id, date: today() });
  res.json({ message: 'Check-in removed' });
}));

/* ---------- weekly / monthly report (aggregation) ---------- */
app.get('/api/reports', auth, wrap(async (req, res) => {
  const period = req.query.period === 'month' ? 'month' : 'week';
  const t = today();
  const start = period === 'week' ? weekStart(t) : t.slice(0, 8) + '01';
  const elapsed = daysBetween(start, t) + 1;

  const counts = await CheckIn.aggregate([
    { $match: { user: new mongoose.Types.ObjectId(req.user.id), date: { $gte: start } } },
    { $group: { _id: '$habit', count: { $sum: 1 } } },
  ]);
  const map = Object.fromEntries(counts.map((c) => [String(c._id), c.count]));
  const habits = await Habit.find({ user: req.user.id });

  const rows = habits.map((h) => {
    const done = map[h._id] || 0;
    const expected = h.frequency === 'daily' ? elapsed : h.target * Math.ceil(elapsed / 7);
    return {
      habitId: h._id, title: h.title, frequency: h.frequency, target: h.target,
      done, expected, percent: Math.min(100, Math.round((done / expected) * 100)),
    };
  });
  const overall = rows.length ? Math.round(rows.reduce((s, r) => s + r.percent, 0) / rows.length) : 0;
  res.json({ period, from: start, to: t, overall, rows });
}));

/* ---------- admin: overall user activity (aggregation) ---------- */
app.get('/api/admin/activity', auth, adminOnly, wrap(async (req, res) => {
  const users = await User.aggregate([
    { $lookup: { from: 'habits', localField: '_id', foreignField: 'user', as: 'habits' } },
    { $lookup: { from: 'checkins', localField: '_id', foreignField: 'user', as: 'checks' } },
    { $project: {
        name: 1, email: 1, role: 1, createdAt: 1,
        habits: { $size: '$habits' }, checkIns: { $size: '$checks' },
        lastCheckIn: { $max: '$checks.date' },
    } },
    { $sort: { checkIns: -1 } },
  ]);
  res.json({
    totals: {
      users: users.length,
      habits: users.reduce((s, u) => s + u.habits, 0),
      checkIns: users.reduce((s, u) => s + u.checkIns, 0),
    },
    users,
  });
}));

/* ---------- start ---------- */
module.exports = app;
if (require.main === module) {
  const PORT = process.env.PORT || 5000;
  connectDB()
    .then(() => app.listen(PORT, () => console.log(`API running on http://localhost:${PORT}`)))
    .catch((e) => { console.error('MongoDB connection failed:', e.message); process.exit(1); });
}
