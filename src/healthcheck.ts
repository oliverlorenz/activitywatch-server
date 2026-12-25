// The runtime image has no shell or wget, so the health check is a Node script.
import { loadConfig } from './server/config.js';

const { port, basePath } = loadConfig(process.env);

const response = await fetch(`http://127.0.0.1:${String(port)}${basePath}/health`);
process.exit(response.ok ? 0 : 1);
