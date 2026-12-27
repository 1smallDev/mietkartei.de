import { randomBytes, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import { setDefaultResultOrder } from 'node:dns';

const { MIETKARTEI_DEVICE_TOKEN: token, PORT: port } = process.env;
if (!token || !/^[0-9a-f]{64}$/.test(token) || !/^\d+$/.test(port ?? '')) {
	throw new Error('Missing local Android server configuration');
}
const authority = `localhost:${port}`;
const origin = `http://${authority}`;
const deviceCookie = Buffer.from(`mietkartei_device=${token}`);

setDefaultResultOrder('ipv4first');
process.env.ORIGIN = origin;
process.env.BODY_SIZE_LIMIT = '12M';
process.env.GEOCODER_URL = 'off';
process.env.UPDATE_CHECK_URL = 'off';
process.env.FEEDBACK_URL = 'off';

const localProof = randomBytes(32).toString('hex');
globalThis.__mietkartei_local_proof = localProof;

// Connected services are disabled in the Android process, including redirects.
const localFetch = globalThis.fetch.bind(globalThis);
globalThis.fetch = async (input, options) => {
	const url = new URL(input instanceof Request ? input.url : input);
	if (url.origin !== origin) throw new TypeError('External requests are disabled on Android');
	return localFetch(input, { ...options, redirect: 'error' });
};

const { handler } = await import('./build/handler.js');
const server = createServer((request, response) => {
	const cookies = (request.headers.cookie ?? '').split(';').map((cookie) => Buffer.from(cookie.trim()));
	const authorized = cookies.some((cookie) =>
		cookie.length === deviceCookie.length && timingSafeEqual(cookie, deviceCookie));
	if (!authorized || request.headers.host !== authority) {
		response.writeHead(403, { 'Cache-Control': 'no-store' }).end();
		return;
	}
	if (request.url === '/__android_ready' && request.method === 'GET') {
		response.writeHead(204, { 'Cache-Control': 'no-store' }).end();
		return;
	}
	request.headers['x-mietkartei-local'] = localProof;
	handler(request, response, () => response.writeHead(404).end());
});

const jobsToken = randomBytes(32).toString('hex');
globalThis.__mietkartei_job_token = jobsToken;
let initialJobs;
let recurringJobs;
let jobsRunning = false;

async function runJobs() {
	if (jobsRunning) return;
	jobsRunning = true;
	try {
		const response = await fetch(origin + '/api/jobs', {
			method: 'POST',
			headers: { cookie: deviceCookie.toString(), authorization: 'Bearer ' + jobsToken,
				'content-type': 'application/json' },
			body: '{}',
			signal: AbortSignal.timeout(300000)
		});
		if (!response.ok) console.error('Local jobs failed:', response.status);
		await response.body?.cancel();
	} catch (error) {
		console.error('Local jobs failed:', error);
	} finally {
		jobsRunning = false;
	}
}

let shutdownRequested = false;
function shutdown() {
	if (shutdownRequested) return;
	shutdownRequested = true;
	clearTimeout(initialJobs);
	clearInterval(recurringJobs);
	server.close(() => {
		globalThis.__mietkartei_close_db?.();
		process.exit(0);
	});
	server.closeIdleConnections();
	setTimeout(() => process.exit(1), 5000).unref();
}

server.listen(Number(port), '127.0.0.1', () => {
	console.log('mietkartei:ready');
	initialJobs = setTimeout(runJobs, 60000).unref();
	recurringJobs = setInterval(runJobs, 3600000).unref();
});
process.stdin.resume();
process.stdin.on('end', shutdown);
process.on('SIGTERM', shutdown);
