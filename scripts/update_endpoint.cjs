const os = require('os');
const fs = require('fs');
const path = require('path');

// 1. Check for cloud URL in .env
let cloudUrl = null;
const envPath = path.resolve(__dirname, '..', '.env');
if (fs.existsSync(envPath)) {
  const envContent = fs.readFileSync(envPath, 'utf8');
  for (const line of envContent.split('\n')) {
    const match = line.match(/^AERO_CLOUD_URL=["']?(http[^\s"']+)["']?/);
    if (match && !match[1].includes('aeromusic.onrender.com')) {
      cloudUrl = match[1];
      break;
    }
  }
}

let endpoint = '';
if (cloudUrl) {
  console.log('[update_endpoint] Using Cloud URL:', cloudUrl);
  endpoint = cloudUrl;
} else {
  let lanIp = 'localhost';
  const ifaces = os.networkInterfaces();
  for (const dev in ifaces) {
    for (const d of ifaces[dev]) {
      if ((d.family === 'IPv4' || d.family === 4) && !d.internal && !d.address.startsWith('169.254')) {
        lanIp = d.address;
        break;
      }
    }
    if (lanIp !== 'localhost') break;
  }
  console.log('[update_endpoint] Detected LAN IP:', lanIp);
  endpoint = `http://${lanIp}:3000`;
}

const targetPath = path.resolve(__dirname, '..', 'src', 'lib', 'default_endpoint.ts');
const fileContent = `export const DEFAULT_API_ENDPOINT: string = '${endpoint}';\n`;
fs.writeFileSync(targetPath, fileContent, 'utf8');
console.log('[update_endpoint] Successfully wrote default endpoint to src/lib/default_endpoint.ts: ' + endpoint);
