import 'dotenv/config';
import { createApp } from './server/app.js';
import { baseUrl, loadConfig } from './server/config.js';
import { service } from './service/index.js';

const config = loadConfig(process.env);

createApp(service, config).listen(config.port, () => {
  console.log(`Server running on port ${config.port} (${baseUrl(config)})`);
});
