import express from "express";
import cors from "cors";
import menuRoutes from "./routes/menu.js";
import orderRoutes from "./routes/orders.js";
import vendorRoutes from "./routes/vendor.js";
import adminRoutes from "./routes/admin.js";
import uploadRoutes from "./routes/upload.js";
import paymentRoutes, { webhook } from "./routes/payments.js";
import userRoutes from "./routes/users.js";

const app = express();

app.use(cors({ origin: process.env.CLIENT_URL?.replace(/\/$/, "") }));

// The webhook needs the raw body, so it must come BEFORE express.json()
app.post("/api/payments/webhook", express.raw({ type: "application/json" }), webhook);

app.use("/api/upload", uploadRoutes); // has its own bigger body limit
app.use(express.json({ limit: "100kb" }));

app.get("/", (req, res) => res.json({ message: "PizzaHub API is running" }));
app.use("/api/users", userRoutes);
app.use("/api/menu", menuRoutes);
app.use("/api/orders", orderRoutes);
app.use("/api/vendor", vendorRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/payments", paymentRoutes);

// Unknown route
app.use((req, res) => res.status(404).json({ message: "Route not found" }));

// Every error ends up here
app.use((error, req, res, next) => {
  const status = error.status || 500;
  if (status >= 500) console.error(error);
  res.status(status).json({
    message: status === 500 ? "Something went wrong on the server" : error.message,
  });
});

export default app;
