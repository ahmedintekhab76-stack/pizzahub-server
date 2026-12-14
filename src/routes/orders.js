import { Router } from "express";
import { menuItems, orders, users } from "../db.js";
import { requireRole, verifyToken } from "../auth.js";
import { HttpError, text, toId } from "../helpers.js";

const router = Router();
router.use(verifyToken, requireRole("customer")); // vendors and admins get 403

// Today's date in Bangladesh, as YYYY-MM-DD
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" }).format(new Date());

const joinItemAndVendor = [
  { $lookup: { from: "menuItems", localField: "itemId", foreignField: "_id", as: "item" } },
  { $lookup: { from: "users", localField: "vendorId", foreignField: "_id", as: "vendor" } },
  { $unwind: { path: "$item", preserveNullAndEmptyArrays: true } },
  { $unwind: { path: "$vendor", preserveNullAndEmptyArrays: true } },
  {
    $project: {
      deliveryDate: 1, deliveryAddress: 1, message: 1, status: 1, createdAt: 1, updatedAt: 1,
      "item._id": 1, "item.itemName": 1, "item.images": 1, "item.price": 1,
      "vendor.name": 1, "vendor.businessName": 1,
    },
  },
];

// Place a new order
router.post("/", async (req, res) => {
  const item = await menuItems.findOne({ _id: toId(req.body?.itemId) });
  if (!item) throw new HttpError(404, "Menu item not found");
  if (item.status !== "approved") throw new HttpError(400, "This item cannot be ordered now");
  if (item.vendorId.equals(req.user._id)) throw new HttpError(403, "You cannot order your own item");

  const vendor = await users.findOne({ _id: item.vendorId });
  if (!vendor || vendor.isBlocked) throw new HttpError(400, "This restaurant is not available");

  const deliveryDate = String(req.body.deliveryDate || "");
  const isRealDate =
    /^\d{4}-\d{2}-\d{2}$/.test(deliveryDate) && !Number.isNaN(Date.parse(deliveryDate));
  if (!isRealDate || deliveryDate < today()) {
    throw new HttpError(400, "Delivery date must be today or later");
  }

  const duplicate = await orders.findOne({
    customerId: req.user._id,
    itemId: item._id,
    deliveryDate,
    status: { $in: ["pending", "accepted"] },
  });
  if (duplicate) throw new HttpError(409, "You already have an active order for this item on this date");

  // customerId and vendorId come from the server, not from the browser
  const result = await orders.insertOne({
    itemId: item._id,
    vendorId: item.vendorId,
    customerId: req.user._id,
    deliveryDate,
    deliveryAddress: text(req.body.deliveryAddress, "Delivery address", { max: 300 }),
    message: text(req.body.message, "Message", { max: 500, required: false }),
    status: "pending",
    createdAt: new Date(),
  });
  res.status(201).json({ _id: result.insertedId });
});

router.get("/overview", async (req, res) => {
  const stats = await orders
    .aggregate([{ $match: { customerId: req.user._id } }, { $group: { _id: "$status", value: { $sum: 1 } } }])
    .toArray();
  const count = (status) => stats.find((s) => s._id === status)?.value || 0;
  res.json({
    total: stats.reduce((sum, s) => sum + s.value, 0),
    pending: count("pending"),
    accepted: count("accepted"),
    rejected: count("rejected"),
    orderStats: stats,
  });
});

router.get("/", async (req, res) => {
  const list = await orders
    .aggregate([{ $match: { customerId: req.user._id } }, { $sort: { createdAt: -1 } }, ...joinItemAndVendor])
    .toArray();
  res.json(list);
});

// Find an order and make sure it belongs to the logged-in customer
async function findOwnOrder(req) {
  const order = await orders.findOne({ _id: toId(req.params.id) });
  if (!order) throw new HttpError(404, "Order not found");
  if (!order.customerId.equals(req.user._id)) throw new HttpError(403, "This is not your order");
  return order;
}

router.get("/:id", async (req, res) => {
  const order = await findOwnOrder(req);
  const [details] = await orders.aggregate([{ $match: { _id: order._id } }, ...joinItemAndVendor]).toArray();
  res.json(details);
});

router.patch("/:id/cancel", async (req, res) => {
  const order = await findOwnOrder(req);
  const result = await orders.updateOne(
    { _id: order._id, status: "pending" },
    { $set: { status: "cancelled", updatedAt: new Date() } }
  );
  if (!result.modifiedCount) throw new HttpError(409, "Only pending orders can be cancelled");
  res.json({ status: "cancelled" });
});

export default router;
