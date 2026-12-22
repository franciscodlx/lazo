// k6: many families searching one place at once (ADR 0015). Run by scripts/load.sh.
import http from 'k6/http';
import { check } from 'k6';

const BASE = __ENV.BASE || 'http://host.docker.internal:7348';
const GIVEN = [
  'María',
  'José',
  'Juan',
  'Guadalupe',
  'Francisco',
  'Rosa',
  'Antonio',
  'Ana',
  'Luis',
  'Carmen',
  'Lupe',
  'Pepe',
  'Chela',
  'Ximena',
];
const SURNAMES = [
  'Hernández',
  'García',
  'Martínez',
  'López',
  'Gonzales',
  'Peres',
  'Rodríguez',
  'Sánchez',
  'Ramírez',
  'Cruz',
  'Baez',
  'Fernández',
];
const pick = (list) => list[Math.floor(Math.random() * list.length)];

export const options = {
  scenarios: {
    families: {
      executor: 'ramping-arrival-rate',
      startRate: 5,
      timeUnit: '1s',
      preAllocatedVUs: 40,
      maxVUs: 200,
      stages: [
        { target: 30, duration: '15s' },
        { target: 60, duration: '30s' },
        { target: 0, duration: '5s' },
      ],
    },
  },
  thresholds: {
    'http_req_duration{endpoint:check}': ['p(95)<300', 'p(99)<800'],
    'http_req_failed{endpoint:check}': ['rate<0.01'],
    checks: ['rate>0.99'],
  },
};

export default function () {
  const query = {
    givenNames: pick(GIVEN),
    firstSurname: pick(SURNAMES),
    age: { years: 20 + Math.floor(Math.random() * 60) },
  };
  const res = http.post(`${BASE}/api/check`, JSON.stringify(query), {
    headers: { 'Content-Type': 'application/json' },
    tags: { endpoint: 'check' },
  });
  check(res, {
    'answered 200': (r) => r.status === 200,
    'signed answer': (r) => typeof r.json('signature') === 'string',
  });
}
