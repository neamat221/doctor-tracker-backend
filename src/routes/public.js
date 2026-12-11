import { Router } from 'express';
import Doctor from '../models/Doctor.js';
import { asyncHandler } from '../utils/helpers.js';

const router = Router();

router.get('/doctors', asyncHandler(async (req, res) => {
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 6, 1), 12);
  const items = await Doctor.find({ hospital: { $nin: ['', 'Not specified'] } })
    .select('name specialization hospital')
    .sort({ createdAt: -1 })
    .limit(limit)
    .lean();
  res.json({ data: items });
}));

export default router;
