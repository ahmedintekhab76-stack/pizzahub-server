import serverless from "serverless-http";
import app from "../../src/app.js";

// Netlify runs the whole Express app as one serverless function
export const handler = serverless(app, { basePath: "/.netlify/functions/api" });
