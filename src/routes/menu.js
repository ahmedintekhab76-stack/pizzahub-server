import { Router } from "express";
import { menuItems } from "../db.js";
import { verifyToken } from "../auth.js";
import { CATEGORIES, HttpError, searchRegex, toId } from "../helpers.js";

const router = Router();

// Join every item with its vendor and pick only safe vendor fields
const withVendor = [
  { $lookup: { from: "users", localField: "vendorId", foreignField: "_id", as: "vendor" } },
  { $unwind: "$vendor" },
  { $match: { "vendor.isBlocked": { $ne: true } } },
  {
    $addFields: {
      premium: {
        $and: [
          { $eq: ["$vendor.subscriptionPlan", "premium"] },
          { $gt: ["$vendor.subscriptionExpiresAt", "$$NOW"] },
        ],
      },
    },
  },
];

const hideFields = {
  $project: {
    "vendor.email": 0, "vendor.role": 0, "vendor.emailVerified": 0, "vendor.isBlocked": 0,
    "vendor.stripeCustomerId": 0, "vendor.stripeSubscriptionId": 0, "vendor.needsRole": 0,
    "vendor.subscriptionPlan": 0, "vendor.subscriptionExpiresAt": 0,
    "vendor.address": 0, "vendor.phone": 0,
  },
};

// GET /api/menu?search=&category=&location=&minPrice=&maxPrice=&sort=&page=&limit=
router.get("/", async (req, res) => {
  const { search, category, location, minPrice, maxPrice, sort } = req.query;
  const page = Math.max(parseInt(req.query.page) || 1, 1);
  const limit = Math.min(Math.max(parseInt(req.query.limit) || 9, 1), 24);

  const match = { status: "approved" };
  if (CATEGORIES.includes(category)) match.category = category;
  if (location) match.location = searchRegex(location);
  if (Number(minPrice) > 0 || Number(maxPrice) > 0) {
    match.price = {};
    if (Number(minPrice) > 0) match.price.$gte = Number(minPrice);
    if (Number(maxPrice) > 0) match.price.$lte = Number(maxPrice);
  }

  const sortOptions = {
    price_asc: { price: 1, _id: 1 },
    price_desc: { price: -1, _id: 1 },
    newest: { createdAt: -1 },
    featured: { premium: -1, createdAt: -1 },
  };

  const pipeline = [{ $match: match }, ...withVendor];

  // Advanced search: item name, description or restaurant name
  if (search) {
    const regex = searchRegex(search);
    pipeline.push({
      $match: { $or: [{ itemName: regex }, { description: regex }, { "vendor.businessName": regex }] },
    });
  }

  pipeline.push({
    $facet: {
      items: [
        { $sort: sortOptions[sort] || sortOptions.featured },
        { $skip: (page - 1) * limit },
        { $limit: limit },
        hideFields,
      ],
      count: [{ $count: "total" }],
    },
  });

  const [result] = await menuItems.aggregate(pipeline).toArray();
  const total = result.count[0]?.total || 0;
  res.json({ items: result.items, total, page, pages: Math.ceil(total / limit) || 1 });
});

// List of locations for the filter dropdown
router.get("/locations", async (req, res) => {
  const locations = await menuItems.distinct("location", { status: "approved" });
  res.json(locations.sort());
});

// Item details (private)
router.get("/:id", verifyToken, async (req, res) => {
  const [item] = await menuItems
    .aggregate([{ $match: { _id: toId(req.params.id) } }, ...withVendor, hideFields])
    .toArray();

  // Unapproved items are visible only to their owner and admins
  const isOwner = item && item.vendorId.equals(req.user._id);
  if (!item || (item.status !== "approved" && !isOwner && req.user.role !== "admin")) {
    throw new HttpError(404, "Menu item not found");
  }
  res.json(item);
});

export default router;
