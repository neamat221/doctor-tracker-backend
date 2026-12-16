import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { ZodError } from "zod";
import User from "../models/User.js";
import Doctor from "../models/Doctor.js";
import { verifyIdToken, classifyVerifyError } from "../config/firebase.js";
import { HttpError, asyncHandler } from "../utils/helpers.js";

export async function findOrCreateFirebaseUser(
  decoded,
  requestedRole = "patient",
) {
  if (!decoded?.uid) throw new HttpError(401, "Invalid Firebase token");
  const email = decoded.email?.toLowerCase();
  const emailVerified = decoded.email_verified === true;

  let user = await User.findOne({ firebaseUid: decoded.uid });

  if (!user && email) {
    user = await User.findOne({ email });
    if (user) {
      if (!emailVerified) {
        throw new HttpError(
          403,
          "Please verify your email address before signing in.",
        );
      }
      if (user.firebaseUid !== decoded.uid) {
        user.firebaseUid = decoded.uid;
        await user.save();
      }
    }
  }

  if (!user) {
    if (!email)
      throw new HttpError(401, "Firebase account has no email address");
    const role = requestedRole === "doctor" ? "doctor" : "patient";
    try {
      user = await User.create({
        firebaseUid: decoded.uid,
        email,
        name: decoded.name || email.split("@")[0],
        role,
        status: role === "doctor" ? "pending" : "approved",
      });
    } catch (err) {
      if (err?.code === 11000) {
        user = await User.findOne({
          $or: [{ firebaseUid: decoded.uid }, { email }],
        });
      }
      if (!user) throw err;
    }
  }

  return user.toObject ? user.toObject() : user;
}

export const protect = asyncHandler(async (req, res, next) => {
  const header = req.headers.authorization;
  const token =
    req.cookies?.token ||
    (header?.startsWith("Bearer ") ? header.slice(7) : null);
  if (!token) throw new HttpError(401, "Please sign in to continue");

  let user;
  let payload;
  try {
    payload = jwt.verify(token, process.env.JWT_SECRET);
  } catch {
    payload = null;
  }

  if (payload) {
    if (!mongoose.isValidObjectId(payload.id)) {
      throw new HttpError(
        401,
        "Your session has expired. Please sign in again",
      );
    }
    user = await User.findById(payload.id).lean();
  } else {
    try {
      const decoded = await verifyIdToken(token);
      user = await findOrCreateFirebaseUser(decoded);
    } catch (err) {
      if (err instanceof HttpError) throw err;
      const info = classifyVerifyError(err);
      console.error(
        "Firebase token verification failed:",
        err?.code || err?.name || "unknown",
        "-",
        err?.message || err,
      );
      const error = new HttpError(info.status, info.message);
      error.appCode = info.code;
      throw error;
    }
  }

  if (!user) throw new HttpError(401, "Account no longer exists");
  req.user = user;
  next();
});

export const restrictTo =
  (...roles) =>
  (req, res, next) =>
    roles.includes(req.user.role)
      ? next()
      : next(new HttpError(403, "You do not have permission to do this"));

export const requireApprovedDoctor = (req, res, next) => {
  if (req.user.role === "doctor" && req.user.status !== "approved") {
    return next(
      new HttpError(403, "Your doctor account is pending admin approval"),
    );
  }
  next();
};

export const requireDoctorProfile = asyncHandler(async (req, res, next) => {
  if (req.user.role !== "doctor")
    return next(new HttpError(403, "Doctor access required"));
  const doctor = await Doctor.findOne({ user: req.user._id });
  if (!doctor)
    return next(
      new HttpError(403, "Please complete your doctor profile first"),
    );
  req.doctor = doctor;
  next();
});

export const validate =
  (schema, source = "body") =>
  (req, res, next) => {
    try {
      req.valid = { ...(req.valid || {}), [source]: schema.parse(req[source]) };
      next();
    } catch (e) {
      next(e);
    }
  };

export const validId =
  (...names) =>
  (req, res, next) => {
    for (const n of names) {
      if (!mongoose.isValidObjectId(req.params[n]))
        return next(new HttpError(400, `Invalid ${n}`));
    }
    next();
  };

export const notFound = (req, res, next) =>
  next(new HttpError(404, `Route not found: ${req.method} ${req.originalUrl}`));

export const errorHandler = (err, req, res, _next) => {
  if (err?.type === "entity.parse.failed" || err?.message === "Invalid JSON") {
    return res.status(400).json({ message: "Invalid JSON request body" });
  }

  if (err instanceof ZodError) {
    return res.status(400).json({
      message: "Please check the highlighted fields",
      errors: err.issues.map((i) => ({
        path: i.path.join("."),
        message: i.message,
      })),
    });
  }

  if (err?.name === "ValidationError") {
    const errors = Object.values(err.errors || {}).map((e) => ({
      path: e.path,
      message: e.message,
    }));
    return res
      .status(400)
      .json({ message: "Please check the highlighted fields", errors });
  }

  if (err?.name === "CastError") {
    return res.status(400).json({ message: `Invalid ${err.path || "value"}` });
  }

  if (err.code === 11000) {
    const field = Object.keys(err.keyPattern || {})[0] || "value";
    return res
      .status(409)
      .json({
        message: `That ${field} is already in use`,
        errors: [{ path: field, message: "Already in use" }],
      });
  }

  const firebaseCode = typeof err?.code === "string" ? err.code : "";
  if (firebaseCode.startsWith("auth/")) {
    console.error("Firebase auth error:", firebaseCode, err.message);
    return res
      .status(401)
      .json({
        message: "Invalid or expired Firebase token",
        code: "INVALID_TOKEN",
      });
  }
  if (firebaseCode.startsWith("app/")) {
    console.error("Firebase Admin misconfigured:", firebaseCode, err.message);
    return res
      .status(503)
      .json({
        message: "Sign-in service is not configured correctly",
        code: "FIREBASE_UNAVAILABLE",
      });
  }

  const status = err.status || 500;
  if (status >= 500)
    console.error(
      `[${req.method} ${req.originalUrl}]`,
      firebaseCode || err.name || "",
      err.stack || err,
    );
  const body = {
    message: status >= 500 ? "Something went wrong on our side" : err.message,
  };
  if (err.appCode) body.code = err.appCode;
  res.status(status).json(body);
};
