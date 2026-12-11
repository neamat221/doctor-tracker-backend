import 'dotenv/config';
import mongoose from 'mongoose';
import User from './models/User.js';
import Doctor from './models/Doctor.js';
import Patient from './models/Patient.js';

const pick = (a) => a[Math.floor(Math.random() * a.length)];
const specs = ['Cardiology', 'Neurology', 'Pediatrics', 'Orthopedics', 'Dermatology', 'Oncology', 'Psychiatry', 'General Medicine'];
const hospitals = ['Square Hospital', 'United Hospital', 'Evercare Hospital', 'Labaid Hospital', 'Popular Medical'];
const conditions = ['Hypertension', 'Diabetes', 'Migraine', 'Asthma', 'Fracture', 'Eczema', 'Anxiety', 'Flu', 'Arthritis'];
const first = ['Aisha', 'Rahim', 'Nadia', 'Tanvir', 'Farhana', 'Imran', 'Sadia', 'Kabir', 'Mitu', 'Arif', 'Lamia', 'Sohan'];
const last = ['Rahman', 'Chowdhury', 'Akter', 'Hossain', 'Islam', 'Khan', 'Sarker', 'Ahmed'];
const name = () => `${pick(first)} ${pick(last)}`;
const daysAgo = (n) => new Date(Date.now() - n * 864e5);

await mongoose.connect(process.env.MONGODB_URI);
await Promise.all([Doctor.deleteMany(), Patient.deleteMany()]);
await User.deleteMany({ email: process.env.ADMIN_EMAIL });
await User.create({ name: 'Admin', email: process.env.ADMIN_EMAIL || 'admin@doctortracker.com', password: process.env.ADMIN_PASSWORD || 'Admin@12345' });

const doctors = await Doctor.insertMany(
  Array.from({ length: 14 }, (_, i) => ({
    name: `Dr. ${name()}`, specialization: pick(specs), hospital: pick(hospitals),
    phone: `+8801${700000000 + i * 1137}`, email: `doctor${i + 1}@clinic.test`, createdAt: daysAgo(Math.floor(Math.random() * 60)),
  }))
);
await Patient.insertMany(
  Array.from({ length: 180 }, () => ({
    name: name(), age: 1 + Math.floor(Math.random() * 85), gender: pick(['male', 'female', 'other']),
    condition: pick(conditions), phone: `+8801${800000000 + Math.floor(Math.random() * 99999999)}`,
    admittedAt: daysAgo(Math.floor(Math.random() * 60)), doctor: pick(doctors)._id,
  }))
);
await Promise.all([Doctor.syncIndexes(), Patient.syncIndexes()]);
console.log(`Seeded admin (${process.env.ADMIN_EMAIL || 'admin@doctortracker.com'}), ${doctors.length} doctors, 180 patients`);
await mongoose.disconnect();
