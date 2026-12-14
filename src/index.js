import "dotenv/config"; // must be first, so .env is loaded before other files
const { default: app } = await import("./app.js");

const port = process.env.PORT || 5000;
app.listen(port, () => console.log(`PizzaHub API: http://localhost:${port}`));
