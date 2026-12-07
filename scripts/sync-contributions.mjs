import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataPath = path.resolve(__dirname, '..', 'data', 'contributions.json');
const token = process.env.GITHUB_TOKEN || '';

const headers = {
  'User-Agent': 'es-77-board-sync',
  Accept: 'application/vnd.github+json',
  ...(token ? { Authorization: `Bearer ${token}` } : {}),
};

async function fetchJson(url) {
  const res = await fetch(url, { headers });
  if (!res.ok) {
    throw new Error(`${res.status} ${res.statusText} for ${url}`);
  }
  return res.json();
}

async function main() {
  const tickets = JSON.parse(fs.readFileSync(dataPath, 'utf8'));
  let changed = false;

  for (const ticket of tickets) {
    try {
      const pr = await fetchJson(`https://api.github.com/repos/${ticket.repo}/pulls/${ticket.pr}`);
      const nextFinal = pr.merged ? 'merged' : pr.state === 'closed' ? 'closed' : 'open';
      if (ticket.final !== nextFinal) {
        console.log(`${ticket.repo}#${ticket.pr}: ${ticket.final} -> ${nextFinal}`);
        ticket.final = nextFinal;
        if (nextFinal !== 'open') {
          delete ticket.badge;
        }
        changed = true;
      }
    } catch (err) {
      console.warn(`Skipping ${ticket.repo}#${ticket.pr}: ${err.message}`);
    }
  }

  if (changed) {
    fs.writeFileSync(dataPath, `${JSON.stringify(tickets, null, 2)}\n`, 'utf8');
    console.log('Updated data/contributions.json');
  } else {
    console.log('No PR status changes detected.');
  }
}

main();
