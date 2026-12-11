import { Router } from 'express';
import Doctor from '../models/Doctor.js';
import Patient from '../models/Patient.js';
import { asyncHandler, HttpError, escapeRegex, dateRange, paginate, pageMeta } from '../utils/helpers.js';
import { validate, validId, restrictTo } from '../middleware/index.js';
import { doctorSchema, doctorListQuery, patientSchema, listQuery } from '../validators.js';

const router = Router();
const SORTS = { newest: { createdAt: -1 }, oldest: { createdAt: 1 }, name: { name: 1 } };
const PSORTS = { newest: { admittedAt: -1 }, oldest: { admittedAt: 1 }, name: { name: 1 } };

router.get('/meta', asyncHandler(async (req, res) => {
  const [specializations, hospitals, doctors] = await Promise.all([
    Doctor.distinct('specialization'),
    Doctor.distinct('hospital'),
    Doctor.find().select('name').sort({ name: 1 }).limit(500).lean(),
  ]);
  res.json({ specializations: specializations.sort(), hospitals: hospitals.sort(), doctors });
}));

router.get('/me/profile', restrictTo('doctor'), asyncHandler(async (req, res) => {
  const doctor = await Doctor.findOne({ user: req.user._id }).lean();
  res.json({ data: doctor || null });
}));

router.put('/me/profile', restrictTo('doctor'), validate(doctorSchema), asyncHandler(async (req, res) => {
  const body = { ...req.valid.body, email: req.user.email, user: req.user._id, name: req.valid.body.name || req.user.name };
  let doctor = await Doctor.findOne({ user: req.user._id });
  if (doctor) {
    doctor = await Doctor.findByIdAndUpdate(doctor._id, body, { new: true, runValidators: true });
  } else {
    doctor = await Doctor.create(body);
  }
  res.json({ data: doctor });
}));

router.get('/', validate(doctorListQuery, 'query'), asyncHandler(async (req, res) => {
  const { page, limit, search, specialization, hospital, from, to, sort } = req.valid.query;
  const filter = {};
  if (search) {
    const r = new RegExp(escapeRegex(search), 'i');
    filter.$or = [{ name: r }, { specialization: r }, { hospital: r }, { email: r }];
  }
  if (specialization) filter.specialization = specialization;
  if (hospital) filter.hospital = hospital;
  const range = dateRange(from, to);
  if (range) filter.createdAt = range;

  const [items, total] = await Promise.all([
    Doctor.find(filter).sort(SORTS[sort]).skip(paginate(page, limit).skip).limit(limit).lean(),
    Doctor.countDocuments(filter),
  ]);

  const counts = await Patient.aggregate([
    { $match: { doctor: { $in: items.map((d) => d._id) } } },
    { $group: { _id: '$doctor', n: { $sum: 1 } } },
  ]);
  const map = new Map(counts.map((c) => [String(c._id), c.n]));
  res.json({ data: items.map((d) => ({ ...d, patientCount: map.get(String(d._id)) || 0 })), meta: pageMeta(total, page, limit) });
}));

router.post('/', restrictTo('admin'), validate(doctorSchema), asyncHandler(async (req, res) => {
  const doctor = await Doctor.create(req.valid.body);
  res.status(201).json({ data: doctor });
}));

router.get('/:id', validId('id'), asyncHandler(async (req, res) => {
  const doctor = await Doctor.findById(req.params.id).lean();
  if (!doctor) throw new HttpError(404, 'Doctor not found');
  const patientCount = await Patient.countDocuments({ doctor: doctor._id });
  res.json({ data: { ...doctor, patientCount } });
}));

router.put('/:id', restrictTo('admin'), validId('id'), validate(doctorSchema), asyncHandler(async (req, res) => {
  const doctor = await Doctor.findByIdAndUpdate(req.params.id, req.valid.body, { new: true, runValidators: true });
  if (!doctor) throw new HttpError(404, 'Doctor not found');
  res.json({ data: doctor });
}));

router.delete('/:id', restrictTo('admin'), validId('id'), asyncHandler(async (req, res) => {
  const doctor = await Doctor.findByIdAndDelete(req.params.id);
  if (!doctor) throw new HttpError(404, 'Doctor not found');
  const { deletedCount } = await Patient.deleteMany({ doctor: doctor._id });
  res.json({ message: 'Doctor deleted', patientsRemoved: deletedCount });
}));

router.get('/:id/patients', validId('id'), validate(listQuery, 'query'), asyncHandler(async (req, res) => {
  if (req.user.role === 'doctor') {
    const mine = await Doctor.findOne({ user: req.user._id }).select('_id').lean();
    if (!mine || String(mine._id) !== req.params.id) throw new HttpError(403, 'You can only view your own patients');
  }
  const { page, limit, search, from, to, sort } = req.valid.query;
  const filter = { doctor: req.params.id };
  if (search) {
    const r = new RegExp(escapeRegex(search), 'i');
    filter.$or = [{ name: r }, { condition: r }];
  }
  const range = dateRange(from, to);
  if (range) filter.admittedAt = range;
  const [items, total] = await Promise.all([
    Patient.find(filter).sort(PSORTS[sort]).skip(paginate(page, limit).skip).limit(limit).lean(),
    Patient.countDocuments(filter),
  ]);
  res.json({ data: items, meta: pageMeta(total, page, limit) });
}));

router.post('/:id/patients', restrictTo('admin'), validId('id'), validate(patientSchema), asyncHandler(async (req, res) => {
  if (!(await Doctor.exists({ _id: req.params.id }))) throw new HttpError(404, 'Doctor not found');
  const { record, ...rest } = req.valid.body;
  const patient = await Patient.create({ ...rest, doctor: req.params.id, records: record ? [record] : [] });
  res.status(201).json({ data: patient });
}));

router.delete('/:id/patients/:patientId', restrictTo('admin'), validId('id', 'patientId'), asyncHandler(async (req, res) => {
  const patient = await Patient.findOneAndDelete({ _id: req.params.patientId, doctor: req.params.id });
  if (!patient) throw new HttpError(404, 'Patient not found for this doctor');
  res.json({ message: 'Patient removed' });
}));

export default router;
