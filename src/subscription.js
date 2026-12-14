import { users, menuItems } from "./db.js";
import { FREE_LIMIT, HttpError, isPremium } from "./helpers.js";

// Items that use up a "slot": waiting for approval or already published
const COUNTED = ["pending", "approved"];

// Throws an error if a free vendor has no free slot left
export async function checkItemLimit(vendor, ignoreItemId) {
  if (isPremium(vendor)) return;

  const filter = { vendorId: vendor._id, status: { $in: COUNTED } };
  if (ignoreItemId) filter._id = { $ne: ignoreItemId };

  const count = await menuItems.countDocuments(filter);
  if (count >= FREE_LIMIT) {
    throw new HttpError(403, `Free plan allows only ${FREE_LIMIT} active items. Upgrade to Premium.`);
  }
}

// When Premium ends, keep the 3 oldest items and deactivate the rest
export async function downgradeVendor(vendorId) {
  await users.updateOne(
    { _id: vendorId },
    { $set: { subscriptionPlan: "free", subscriptionExpiresAt: null } }
  );

  const extra = await menuItems
    .find({ vendorId, status: { $in: COUNTED } })
    .sort({ createdAt: 1 })
    .skip(FREE_LIMIT)
    .toArray();

  if (extra.length) {
    await menuItems.updateMany(
      { _id: { $in: extra.map((item) => item._id) } },
      { $set: { status: "inactive" } }
    );
  }
}
