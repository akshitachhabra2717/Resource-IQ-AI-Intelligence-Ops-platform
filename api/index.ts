// Vercel serverless entry point: the whole Express API runs as one function.
// All /api/* requests are rewritten here by vercel.json.
import app from '../server.ts';

export default app;
