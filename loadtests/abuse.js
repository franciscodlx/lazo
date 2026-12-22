// k6: one connection hammering a place with the production limits (ADR 0015). The limit must hold
// (429 after 30 searches a minute) and the place must keep answering everyone else.
import http from 'k6/http';
import { check } from 'k6';
import { Counter } from 'k6/metrics';

const BASE = __ENV.BASE || 'http://host.docker.internal:7349';
const limited = new Counter('limited');

export const options = {
  scenarios: {
    hammer: {
      executor: 'constant-arrival-rate',
      rate: 50,
      timeUnit: '1s',
      duration: '20s',
      preAllocatedVUs: 20,
      exec: 'hammer',
    },
    health: {
      executor: 'constant-arrival-rate',
      rate: 2,
      timeUnit: '1s',
      duration: '20s',
      preAllocatedVUs: 2,
      exec: 'health',
    },
  },
  thresholds: {
    // Of ~1000 searches from one address, at most the first 30 of each minute get through.
    'http_reqs{endpoint:check,status:200}': ['count<=60'],
    limited: ['count>900'],
    'http_req_duration{endpoint:health}': ['p(95)<200'],
    'checks{endpoint:health}': ['rate==1'],
  },
};

export function hammer() {
  const res = http.post(`${BASE}/api/check`, JSON.stringify({ givenNames: 'María', firstSurname: 'López' }), {
    headers: { 'Content-Type': 'application/json' },
    tags: { endpoint: 'check' },
  });
  if (res.status === 429) limited.add(1);
}

export function health() {
  const res = http.get(`${BASE}/healthz`, { tags: { endpoint: 'health' } });
  check(res, { 'place still answers': (r) => r.status === 200 }, { endpoint: 'health' });
}
