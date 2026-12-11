import { Router } from 'express';
import Doctor from '../models/Doctor.js';
import Patient from '../models/Patient.js';
import Appointment from '../models/Appointment.js';
import { asyncHandler } from '../utils/helpers.js';

const router = Router();
const DAY = 864e5;

function fillDays(rows, days) {
  const map = new Map(rows.map((r) => [r._id, r.count]));
  return Array.from({ length: days }, (_, i) => {
    const d = new Date(Date.now() - (days - 1 - i) * DAY).toISOString().slice(0, 10);
    return { date: d, count: map.get(d) || 0 };
  });
}
const byDay = (field, since, match = {}) => [
  { $match: { ...match, [field]: { $gte: since } } },
  { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: `$${field}` } }, count: { $sum: 1 } } },
];

router.get('/', asyncHandler(async (req, res) => {
  if (req.user.role === 'patient') {
    const populate = 'name specialization hospital phone email';
    let appointments = await Appointment.find({ patient: req.user._id }).sort({ createdAt: -1 }).populate('doctor', populate).lean();
    if (!appointments.length) {
      const legacy = await Patient.find({ bookedBy: req.user._id }).sort({ createdAt: -1 }).populate('doctor', populate).lean();
      appointments = legacy.map((p) => ({ ...p, status: p.appointmentStatus || 'pending' }));
    }
    appointments = appointments.map((a) => ({ ...a, appointmentStatus: a.status }));
    return res.json({ role: 'patient', appointments, appointment: appointments[0] || null });
  }
  const days = Math.min(Math.max(parseInt(req.query.days) || 30, 7), 365);
  const since = new Date(Date.now() - (days - 1) * DAY);
  since.setUTCHours(0, 0, 0, 0);

  if (req.user.role === 'doctor') {
    const doctor = await Doctor.findOne({ user: req.user._id }).lean();
    if (!doctor) {
      return res.json({
        days,
        role: 'doctor',
        needsProfile: true,
        totals: { patients: 0, newPatients: 0 },
        conditions: [],
        patientsOverTime: fillDays([], days),
      });
    }
    const match = { doctor: doctor._id };
    const [totalPatients, newPatients, conditions, patientsRows] = await Promise.all([
      Patient.countDocuments(match),
      Patient.countDocuments({ ...match, admittedAt: { $gte: since } }),
      Patient.aggregate([
        { $match: match },
        { $group: { _id: '$condition', count: { $sum: 1 } } },
        { $sort: { count: -1 } },
        { $limit: 6 },
        { $project: { _id: 0, name: '$_id', count: 1 } },
      ]),
      Patient.aggregate(byDay('admittedAt', since, match)),
    ]);
    return res.json({
      days,
      role: 'doctor',
      needsProfile: false,
      doctor,
      totals: { patients: totalPatients, newPatients },
      conditions,
      patientsOverTime: fillDays(patientsRows, days),
    });
  }

  const [totalDoctors, totalPatients, newPatients, newDoctors, perDoctor, conditions, specializations, patientsRows, doctorsRows] =
    await Promise.all([
      Doctor.estimatedDocumentCount(),
      Patient.estimatedDocumentCount(),
      Patient.countDocuments({ admittedAt: { $gte: since } }),
      Doctor.countDocuments({ createdAt: { $gte: since } }),
      Patient.aggregate([
        { $group: { _id: '$doctor', count: { $sum: 1 } } },
        { $sort: { count: -1 } },
        { $limit: 8 },
        { $lookup: { from: 'doctors', localField: '_id', foreignField: '_id', as: 'd' } },
        { $unwind: '$d' },
        { $project: { _id: 0, name: '$d.name', count: 1 } },
      ]),
      Patient.aggregate([
        { $group: { _id: '$condition', count: { $sum: 1 } } },
        { $sort: { count: -1 } },
        { $limit: 6 },
        { $project: { _id: 0, name: '$_id', count: 1 } },
      ]),
      Doctor.aggregate([
        { $group: { _id: '$specialization', count: { $sum: 1 } } },
        { $sort: { count: -1 } },
        { $limit: 8 },
        { $project: { _id: 0, name: '$_id', count: 1 } },
      ]),
      Patient.aggregate(byDay('admittedAt', since)),
      Doctor.aggregate(byDay('createdAt', since)),
    ]);

  res.json({
    days,
    role: req.user.role,
    totals: { doctors: totalDoctors, patients: totalPatients, newPatients, newDoctors, avgPerDoctor: totalDoctors ? +(totalPatients / totalDoctors).toFixed(1) : 0 },
    patientsPerDoctor: perDoctor,
    conditions,
    specializations,
    patientsOverTime: fillDays(patientsRows, days),
    doctorsOverTime: fillDays(doctorsRows, days),
  });
}));

export default router;
