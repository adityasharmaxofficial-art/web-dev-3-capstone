const mongoose = require('mongoose');
const { Schema } = mongoose;

const User = mongoose.model('User', new Schema({
  name: { type: String, required: true },
  email: { type: String, required: true, unique: true, lowercase: true },
  password: { type: String, required: true },
  role: { type: String, enum: ['user', 'admin'], default: 'user' },
  refreshToken: String,
}, { timestamps: true }));

const Habit = mongoose.model('Habit', new Schema({
  user: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  title: { type: String, required: true, trim: true },
  frequency: { type: String, enum: ['daily', 'weekly'], default: 'daily' },
  target: { type: Number, default: 1, min: 1, max: 7 }, // weekly: times per week
}, { timestamps: true }));

const checkSchema = new Schema({
  user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  habit: { type: Schema.Types.ObjectId, ref: 'Habit', required: true },
  date: { type: String, required: true }, // YYYY-MM-DD
}, { timestamps: true });
checkSchema.index({ habit: 1, date: 1 }, { unique: true }); // duplicate prevention
const CheckIn = mongoose.model('CheckIn', checkSchema);

module.exports = { User, Habit, CheckIn };
