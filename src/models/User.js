import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';

const userSchema = new mongoose.Schema(
  {
    name: { type: String, default: 'User', trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    firebaseUid: { type: String, unique: true, sparse: true, index: true },
    password: { type: String, required: function () { return !this.firebaseUid; }, select: false },
    role: { type: String, enum: ['admin', 'doctor', 'patient'], default: 'patient' },
    status: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'approved' },
    phone: { type: String, trim: true, default: '' },
    age: { type: Number, min: 0, max: 130 },
    gender: { type: String, enum: ['male', 'female', 'other', ''], default: '' },
    address: { type: String, trim: true, default: '' },
  },
  { timestamps: true }
);

userSchema.pre('save', async function () {
  if (this.isModified('password')) this.password = await bcrypt.hash(this.password, 12);
});
userSchema.methods.matches = function (plain) {
  return bcrypt.compare(plain, this.password);
};

export default mongoose.model('User', userSchema);
