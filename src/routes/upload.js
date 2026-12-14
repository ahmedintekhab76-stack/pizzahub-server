import express, { Router } from "express";
import { verifyToken } from "../auth.js";
import { HttpError } from "../helpers.js";

const router = Router();

// The browser sends the image as base64; the ImgBB key stays on the server
router.post("/", verifyToken, express.json({ limit: "5mb" }), async (req, res) => {
  const image = String(req.body?.image || "");
  const match = image.match(/^data:image\/(png|jpe?g|webp);base64,([A-Za-z0-9+/=]+)$/);
  if (!match) throw new HttpError(400, "Please choose a PNG, JPG or WEBP image");
  if (match[2].length > 4_000_000) throw new HttpError(400, "Image must be smaller than 3 MB");

  const form = new URLSearchParams({ image: match[2] });
  const response = await fetch(`https://api.imgbb.com/1/upload?key=${process.env.IMGBB_API_KEY}`, {
    method: "POST",
    body: form,
  });
  const data = await response.json().catch(() => null);
  if (!data?.success) throw new HttpError(502, "Image upload failed. Please try again.");

  res.json({ url: data.data.url });
});

export default router;
