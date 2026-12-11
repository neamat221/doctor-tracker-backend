import mongoose from 'mongoose';

const recordSchema = new mongoose.Schema(
  {
    diagnosis: { type: String, trim: true, default: '' },
    prescription: { type: String, trim: true, default: '' },
    notes: { type: String, trim: true, default: '' },
    visitAt: { type: Date, default: Date.now },
  },
  { _id: true }
);

const patientSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    age: { type: Number, required: true, min: 0, max: 130 },
    gender: { type: String, enum: ['male', 'female', 'other'], required: true },
    condition: { type: String, required: true, trim: true },
    phone: { type: String, trim: true, default: '' },
    notes: { type: String, trim: true, default: '' },
    admittedAt: { type: Date, default: Date.now },
    doctor: { type: mongoose.Schema.Types.ObjectId, ref: 'Doctor', required: true },
    bookedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    appointmentStatus: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending' },
    records: { type: [recordSchema], default: [] },
  },
  { timestamps: true }
);

patientSchema.index({ doctor: 1, admittedAt: -1 });
patientSchema.index({ doctor: 1, appointmentStatus: 1, admittedAt: -1 });
patientSchema.index({ condition: 1, admittedAt: -1 });
patientSchema.index({ admittedAt: -1 });
patientSchema.index({ name: 1 });
patientSchema.index({ doctor: 1, name: 1 });

export default mongoose.model('Patient', patientSchema);
