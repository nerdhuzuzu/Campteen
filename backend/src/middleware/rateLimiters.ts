import rateLimit from "express-rate-limit";

function buildRateLimitResponse(errorMessage: string) {
  return {
    success: false,
    error: errorMessage,
    failureCategory: "RATE_LIMIT_EXCEEDED",
  };
}

export const otpRequestLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: buildRateLimitResponse(
    "Too many OTP requests from this network. Please wait before trying again."
  ),
});

export const otpVerifyLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 25,
  standardHeaders: true,
  legacyHeaders: false,
  message: buildRateLimitResponse(
    "Too many OTP verification attempts. Please wait before retrying."
  ),
});

export const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: buildRateLimitResponse(
    "Too many authentication attempts. Please try again in 15 minutes."
  ),
});

export const checkoutAndWalletLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 40,
  standardHeaders: true,
  legacyHeaders: false,
  message: buildRateLimitResponse(
    "Too many checkout or wallet requests in a short window. Please wait a moment."
  ),
});

export const supportTicketLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 15,
  standardHeaders: true,
  legacyHeaders: false,
  message: buildRateLimitResponse(
    "Too many support requests submitted. Please wait a few minutes before submitting another."
  ),
});
