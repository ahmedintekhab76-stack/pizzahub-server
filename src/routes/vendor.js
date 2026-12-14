import { Router } from "express";
import { menuItems, orders, users } from "../db.js";
import { requireRole, verifyToken } from "../auth.js";
import { checkItemLimit } from "../subscription.js";
import { CATEGORIES, HttpError, isPremium, text, toId } from "../helpers.js";

const router = Router();
router.use(verifyToken, requireRole("vendor"));

// Validate the menu item form
function readItem(body = {}) {
  const price = Number(body.price);
  if (!Number.isFinite(price) || price <= 0 || price > 100000) {
    throw new HttpError(400, "Price must be a positive number");
  }
  if (!CATEGORIES.includes(body.category)) throw new HttpError(400, "Choose a valid category");

  const images = Array.isArray(body.images) ? body.images : [];
  const validImage = (url) => typeof url === "string" && /^(https:\/\/|\/images\/)/.test(url);
  if (!images.length || images.length > 4 || !images.every(validImage)) {
    throw new HttpError(400, "Upload between 1 and 4 images");
  }

  return {
    itemName: text(body.itemName, "Item name", { max: 80 }),
    description: text(body.description, "Description", { max: 1000 }),
    location: text(body.location, "Location", { max: 80 }),
    category: body.category,
    price: Math.round(price * 100) / 100,
    images,
  };
}

// Find an item and make sure it belongs to the logged-in vendor
async function findOwnItem(req) {
  const item = await menuItems.findOne({ _id: toId(req.params.id) });
  if (!item) throw new HttpError(404, "Menu item not found");
  if (!item.vendorId.equals(req.user._id)) throw new HttpError(403, "This is not your item");
  return item;
}

router.get("/overview", async (req, res) => {
  const vendorId = req.user._id;
  const [totalItems, activeItems, pendingOrders, acceptedOrders, itemStats, orderStats] =
    await Promise.all([
      menuItems.countDocuments({ vendorId }),
      menuItems.countDocuments({ vendorId, status: "approved" }),
      orders.countDocuments({ vendorId, status: "pending" }),
      orders.countDocuments({ vendorId, status: "accepted" }),
      menuItems.aggregate([{ $match: { vendorId } }, { $group: { _id: "$status", value: { $sum: 1 } } }]).toArray(),
      orders.aggregate([{ $match: { vendorId } }, { $group: { _id: "$status", value: { $sum: 1 } } }]).toArray(),
    ]);
  const plan = isPremium(req.user) ? "Premium" : "Free";
  res.json({ totalItems, activeItems, pendingOrders, acceptedOrders, plan, itemStats, orderStats });
});

router.get("/items", async (req, res) => {
  res.json(await menuItems.find({ vendorId: req.user._id }).sort({ createdAt: -1 }).toArray());
});

router.get("/items/:id", async (req, res) => {
  res.json(await findOwnItem(req));
});

router.post("/items", async (req, res) => {
  const data = readItem(req.body);
  await checkItemLimit(req.user);
  const item = { ...data, vendorId: req.user._id, status: "pending", createdAt: new Date() };
  const result = await menuItems.insertOne(item);
  res.status(201).json({ ...item, _id: result.insertedId });
});

// Editing sends the item back to the admin for approval
router.put("/items/:id", async (req, res) => {
  const item = await findOwnItem(req);
  const data = readItem(req.body);
  await checkItemLimit(req.user, item._id);
  await menuItems.updateOne({ _id: item._id }, { $set: { ...data, status: "pending" } });
  res.json({ message: "Item updated and sent for approval" });
});

// Availability: only an approved item can be switched off and on again
router.patch("/items/:id/availability", async (req, res) => {
  const item = await findOwnItem(req);
  if (!["approved", "inactive"].includes(item.status)) {
    throw new HttpError(400, "Only approved items can change availability");
  }
  const status = req.body?.available ? "approved" : "inactive";
  if (status === "approved") await checkItemLimit(req.user, item._id);
  await menuItems.updateOne({ _id: item._id }, { $set: { status } });
  res.json({ status });
});

router.delete("/items/:id", async (req, res) => {
  const item = await findOwnItem(req);
  await menuItems.deleteOne({ _id: item._id });
  // Pending orders of a deleted item cannot be delivered
  await orders.updateMany(
    { itemId: item._id, status: "pending" },
    { $set: { status: "rejected", updatedAt: new Date() } }
  );
  res.json({ message: "Item deleted" });
});

router.get("/orders", async (req, res) => {
  const list = await orders
    .aggregate([
      { $match: { vendorId: req.user._id } },
      { $sort: { createdAt: -1 } },
      { $lookup: { from: "menuItems", localField: "itemId", foreignField: "_id", as: "item" } },
      { $lookup: { from: "users", localField: "customerId", foreignField: "_id", as: "customer" } },
      { $unwind: { path: "$item", preserveNullAndEmptyArrays: true } },
      { $unwind: { path: "$customer", preserveNullAndEmptyArrays: true } },
      {
        $project: {
          deliveryDate: 1, deliveryAddress: 1, message: 1, status: 1, createdAt: 1,
          "item.itemName": 1, "item.images": 1, "item.price": 1,
          "customer.name": 1, "customer.email": 1,
        },
      },
    ])
    .toArray();
  res.json(list);
});

// Accept or reject: only pending orders, only once
router.patch("/orders/:id", async (req, res) => {
  const status = req.body?.status;
  if (!["accepted", "rejected"].includes(status)) throw new HttpError(400, "Invalid status");

  const order = await orders.findOne({ _id: toId(req.params.id) });
  if (!order) throw new HttpError(404, "Order not found");
  if (!order.vendorId.equals(req.user._id)) throw new HttpError(403, "This is not your order");

  // The status filter makes sure two clicks cannot change it twice
  const result = await orders.updateOne(
    { _id: order._id, status: "pending" },
    { $set: { status, updatedAt: new Date() } }
  );
  if (!result.modifiedCount) throw new HttpError(409, "This order was already processed");
  res.json({ status });
});

router.get("/subscription", async (req, res) => {
  const user = await users.findOne({ _id: req.user._id });
  res.json({
    plan: isPremium(user) ? "premium" : "free",
    expiresAt: user.subscriptionExpiresAt || null,
    cancelAtPeriodEnd: Boolean(user.cancelAtPeriodEnd),
    price: Number(process.env.PREMIUM_PRICE_CENTS || 1999) / 100,
  });
});

export default router;
