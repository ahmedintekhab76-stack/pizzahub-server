import { Router } from "express";
import { menuItems, orders, transactions, users } from "../db.js";
import { requireRole, verifyToken } from "../auth.js";
import { checkItemLimit } from "../subscription.js";
import { HttpError, searchRegex, toId } from "../helpers.js";

const router = Router();
router.use(verifyToken, requireRole("admin"));

router.get("/overview", async (req, res) => {
  const group = (collection, field) =>
    collection.aggregate([{ $group: { _id: `$${field}`, value: { $sum: 1 } } }]).toArray();

  const [totalUsers, vendors, customers, totalItems, pendingItems, totalTransactions, roleStats, itemStats] =
    await Promise.all([
      users.countDocuments(),
      users.countDocuments({ role: "vendor" }),
      users.countDocuments({ role: "customer" }),
      menuItems.countDocuments(),
      menuItems.countDocuments({ status: "pending" }),
      transactions.countDocuments(),
      group(users, "role"),
      group(menuItems, "status"),
    ]);
  res.json({ totalUsers, vendors, customers, totalItems, pendingItems, totalTransactions, roleStats, itemStats });
});

// Search by name or email, filter by role
router.get("/users", async (req, res) => {
  const filter = {};
  if (["admin", "vendor", "customer"].includes(req.query.role)) filter.role = req.query.role;
  if (req.query.search) {
    const regex = searchRegex(req.query.search);
    filter.$or = [{ name: regex }, { email: regex }];
  }
  res.json(await users.find(filter).sort({ createdAt: -1 }).limit(200).toArray());
});

router.patch("/users/:id/block", async (req, res) => {
  const user = await users.findOne({ _id: toId(req.params.id) });
  if (!user) throw new HttpError(404, "User not found");
  if (user.role === "admin") throw new HttpError(403, "Admin accounts cannot be blocked");
  const isBlocked = Boolean(req.body?.isBlocked);
  await users.updateOne({ _id: user._id }, { $set: { isBlocked } });
  res.json({ isBlocked });
});

router.get("/items", async (req, res) => {
  const filter = {};
  if (["pending", "approved", "rejected", "inactive"].includes(req.query.status)) {
    filter.status = req.query.status;
  }
  if (req.query.search) filter.itemName = searchRegex(req.query.search);

  const list = await menuItems
    .aggregate([
      { $match: filter },
      { $sort: { createdAt: -1 } },
      { $lookup: { from: "users", localField: "vendorId", foreignField: "_id", as: "vendor" } },
      { $unwind: { path: "$vendor", preserveNullAndEmptyArrays: true } },
      {
        $project: {
          itemName: 1, category: 1, price: 1, location: 1, images: 1, status: 1, description: 1,
          "vendor.name": 1, "vendor.businessName": 1,
        },
      },
    ])
    .toArray();
  res.json(list);
});

// Approve, reject or deactivate an item
router.patch("/items/:id", async (req, res) => {
  const status = req.body?.status;
  if (!["approved", "rejected", "inactive"].includes(status)) throw new HttpError(400, "Invalid status");

  const item = await menuItems.findOne({ _id: toId(req.params.id) });
  if (!item) throw new HttpError(404, "Menu item not found");

  if (status === "approved") {
    const vendor = await users.findOne({ _id: item.vendorId });
    if (!vendor) throw new HttpError(404, "Vendor not found");
    await checkItemLimit(vendor, item._id);
  }
  await menuItems.updateOne({ _id: item._id }, { $set: { status } });
  res.json({ status });
});

router.delete("/items/:id", async (req, res) => {
  const id = toId(req.params.id);
  const result = await menuItems.deleteOne({ _id: id });
  if (!result.deletedCount) throw new HttpError(404, "Menu item not found");
  await orders.updateMany({ itemId: id, status: "pending" }, { $set: { status: "rejected", updatedAt: new Date() } });
  res.json({ message: "Item deleted" });
});

// Read only: there is no route to edit a payment record
router.get("/transactions", async (req, res) => {
  const list = await transactions
    .aggregate([
      { $sort: { createdAt: -1 } },
      { $lookup: { from: "users", localField: "vendorId", foreignField: "_id", as: "vendor" } },
      { $unwind: { path: "$vendor", preserveNullAndEmptyArrays: true } },
      {
        $project: {
          plan: 1, amount: 1, currency: 1, status: 1, createdAt: 1, stripeSessionId: 1,
          "vendor.name": 1, "vendor.email": 1, "vendor.businessName": 1,
        },
      },
    ])
    .toArray();
  res.json(list);
});

export default router;
