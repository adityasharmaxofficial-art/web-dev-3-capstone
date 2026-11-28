import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from './api';
import { useAuth } from './AuthContext';

/* ---------------- Login / Register ---------------- */
export function AuthPage({ mode }) {
  const { login, register } = useAuth();
  const nav = useNavigate();
  const [f, setF] = useState({ name: '', email: '', password: '' });
  const [err, setErr] = useState('');
  const isLogin = mode === 'login';

  const submit = async (e) => {
    e.preventDefault();
    setErr('');
    try {
      await (isLogin ? login(f) : register(f));
      nav('/');
    } catch (e) { setErr(e.message); }
  };

  return (
    <form className="card auth" onSubmit={submit}>
      <h2>{isLogin ? 'Login' : 'Create account'}</h2>
      {!isLogin && <input placeholder="Name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />}
      <input type="email" placeholder="Email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
      <input type="password" placeholder="Password (min 6)" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />
      {err && <p className="err">{err}</p>}
      <button>{isLogin ? 'Login' : 'Register'}</button>
      <p>{isLogin ? <>No account? <Link to="/register">Register</Link></> : <>Have an account? <Link to="/login">Login</Link></>}</p>
    </form>
  );
}

/* ---------------- Dashboard (habit CRUD + check-in + streaks) ---------------- */
export function Dashboard() {
  const [habits, setHabits] = useState([]);
  const [f, setF] = useState({ title: '', frequency: 'daily', target: 1 });
  const [err, setErr] = useState('');

  const load = () => api('/habits').then(setHabits).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, []);

  const run = async (fn) => { setErr(''); try { await fn(); await load(); } catch (e) { setErr(e.message); } };

  const add = (e) => {
    e.preventDefault();
    run(async () => {
      await api('/habits', { method: 'POST', body: f });
      setF({ title: '', frequency: 'daily', target: 1 });
    });
  };
  const toggle = (h) =>
    run(() => api(`/habits/${h._id}/checkin`, { method: h.doneToday ? 'DELETE' : 'POST' }));
  const edit = (h) => {
    const title = window.prompt('Habit title', h.title);
    if (!title) return;
    let target = h.target;
    if (h.frequency === 'weekly') target = Number(window.prompt('Times per week (1-7)', h.target)) || h.target;
    run(() => api(`/habits/${h._id}`, { method: 'PUT', body: { title, frequency: h.frequency, target } }));
  };
  const del = (h) => window.confirm(`Delete "${h.title}"?`) && run(() => api(`/habits/${h._id}`, { method: 'DELETE' }));

  return (
    <>
      <form className="card row" onSubmit={add}>
        <input placeholder="New habit (e.g. Drink water)" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
        <select value={f.frequency} onChange={(e) => setF({ ...f, frequency: e.target.value, target: 1 })}>
          <option value="daily">Daily</option>
          <option value="weekly">Weekly</option>
        </select>
        {f.frequency === 'weekly' && (
          <input type="number" min="1" max="7" style={{ width: 70 }} value={f.target} onChange={(e) => setF({ ...f, target: e.target.value })} title="times per week" />
        )}
        <button>Add</button>
      </form>
      {err && <p className="err">{err}</p>}
      {habits.length === 0 && <p className="muted">No habits yet. Add your first one above.</p>}
      {habits.map((h) => (
        <div className="card habit" key={h._id}>
          <div className="grow">
            <h3>{h.title}</h3>
            <small className="muted">
              {h.frequency === 'daily' ? 'Every day' : `${h.target}x per week`} · {h.totalCheckIns} total check-ins
            </small>
          </div>
          <div className="streak">🔥 {h.current}<small>current</small></div>
          <div className="streak">🏆 {h.longest}<small>longest</small></div>
          <button className={h.doneToday ? 'done' : ''} onClick={() => toggle(h)}>
            {h.doneToday ? '✓ Done (undo)' : 'Check in'}
          </button>
          <button className="ghost" onClick={() => edit(h)}>Edit</button>
          <button className="ghost danger" onClick={() => del(h)}>Delete</button>
        </div>
      ))}
    </>
  );
}

/* ---------------- Weekly / Monthly report ---------------- */
export function Report() {
  const [period, setPeriod] = useState('week');
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');

  useEffect(() => {
    api('/reports?period=' + period).then(setData).catch((e) => setErr(e.message));
  }, [period]);

  return (
    <>
      <div className="row">
        <button className={period === 'week' ? '' : 'ghost'} onClick={() => setPeriod('week')}>This week</button>
        <button className={period === 'month' ? '' : 'ghost'} onClick={() => setPeriod('month')}>This month</button>
      </div>
      {err && <p className="err">{err}</p>}
      {data && (
        <div className="card">
          <h3>Overall completion: {data.overall}%</h3>
          <small className="muted">{data.from} → {data.to}</small>
          {data.rows.length === 0 && <p className="muted">No habits yet.</p>}
          {data.rows.map((r) => (
            <div key={r.habitId} className="rep">
              <div className="row"><b className="grow">{r.title}</b><span>{r.done}/{r.expected} ({r.percent}%)</span></div>
              <div className="bar"><div style={{ width: r.percent + '%' }} /></div>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

/* ---------------- Admin: overall user activity ---------------- */
export function Admin() {
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => { api('/admin/activity').then(setData).catch((e) => setErr(e.message)); }, []);

  if (err) return <p className="err">{err}</p>;
  if (!data) return <p>Loading...</p>;
  return (
    <>
      <div className="row stats">
        <div className="card grow"><h2>{data.totals.users}</h2>Users</div>
        <div className="card grow"><h2>{data.totals.habits}</h2>Habits</div>
        <div className="card grow"><h2>{data.totals.checkIns}</h2>Check-ins</div>
      </div>
      <div className="card">
        <table>
          <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Habits</th><th>Check-ins</th><th>Last check-in</th></tr></thead>
          <tbody>
            {data.users.map((u) => (
              <tr key={u._id}>
                <td>{u.name}</td><td>{u.email}</td><td>{u.role}</td>
                <td>{u.habits}</td><td>{u.checkIns}</td><td>{u.lastCheckIn || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
