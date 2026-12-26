import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { invoiceFixture } from '#lib/domain/invoice-fixture.ts';
import { createOcrSession, recognize } from './recognize';

const { getDocument, createWorker } = vi.hoisted(() => ({
	getDocument: vi.fn(),
	createWorker: vi.fn()
}));
vi.mock('pdfjs-dist', () => ({ getDocument, GlobalWorkerOptions: {} }));
vi.mock('tesseract.js', () => ({ createWorker }));

const terminate = vi.fn();
const workerRecognize = vi.fn();
const destroy = vi.fn();
const close = vi.fn();
const render = vi.fn(() => ({ promise: Promise.resolve(), cancel: vi.fn() }));
const context = { drawImage: vi.fn(), fillRect: vi.fn() };

function makePage(text: string) {
	const items = text
		? [{ str: text, transform: [1, 0, 0, 1, 10, 20], width: text.length * 5, height: 10 }]
		: [];
	return {
		getViewport: ({ scale }: { scale: number }) => ({
			width: 600 * scale,
			height: 800 * scale,
			convertToViewportPoint: (x: number, y: number) => [x, y]
		}),
		getTextContent: async () => ({ items }),
		render,
		cleanup: vi.fn()
	};
}

beforeEach(() => {
	vi.clearAllMocks();
	getDocument.mockReset();
	vi.stubGlobal('document', { createElement: () => ({ getContext: () => context }) });
	vi.stubGlobal('createImageBitmap', async () => ({ width: 2000, height: 1000, close }));
	createWorker.mockResolvedValue({ recognize: workerRecognize, terminate });
	workerRecognize.mockResolvedValue({
		data: { text: 'Stadtwerke Muster GmbH\nBruttobetrag: 49,90 €' }
	});
});

afterEach(() => vi.unstubAllGlobals());

describe('receipt recognition', () => {
	it('extracts embedded ZUGFeRD XML without invoking OCR', async () => {
		const xml = new TextEncoder().encode(invoiceFixture());
		getDocument.mockReturnValueOnce({
			promise: Promise.resolve({
				numPages: 1,
				getAttachments: async () => ({
					'factur-x.xml': { filename: 'factur-x.xml', content: xml }
				}),
				getPage: async () => makePage('')
			}),
			destroy
		});
		const file = new File(['%PDF-1.7'], 'zugferd.pdf', { type: 'text/plain' });
		expect(await recognize(file, vi.fn())).toMatchObject({
			source: 'ZUGFeRD',
			supplier: 'Fein GmbH',
			total: '119,00'
		});
		expect(createWorker).not.toHaveBeenCalled();
		expect(destroy).toHaveBeenCalledOnce();
	});

	it('never runs OCR on a digital PDF even when invoice regexes match nothing', async () => {
		getDocument.mockReturnValueOnce({
			promise: Promise.resolve({
				numPages: 1,
				getAttachments: async () => null,
				getPage: async () => makePage('Just an ordinary digital memo without amounts')
			}),
			destroy
		});
		const file = new File(['%PDF-1.7'], 'memo.pdf', { type: 'application/pdf' });
		const facts = await recognize(file, vi.fn());
		expect(facts.source).toBe('PDF');
		expect(facts.total).toBe('');
		expect(createWorker).not.toHaveBeenCalled();
		expect(render).not.toHaveBeenCalled();
	});

	it('runs OCR only on scan pages, caps at 3 scan pages, and shares one worker across a batch', async () => {
		const pages = [
			makePage('Digital cover letter text here'),
			makePage(''),
			makePage(''),
			makePage(''),
			makePage('')
		];
		getDocument.mockReturnValueOnce({
			promise: Promise.resolve({
				numPages: 5,
				getAttachments: async () => null,
				getPage: async (n: number) => pages[n - 1]
			}),
			destroy
		});
		const session = createOcrSession();
		const pdf = new File(['%PDF-1.7'], 'mixed.pdf', { type: 'application/pdf' });
		const img = new File([new Uint8Array([0xff, 0xd8, 0xff])], 'photo.jpg', { type: 'image/jpeg' });
		const pdfFacts = await recognize(pdf, vi.fn(), session);
		const imgFacts = await recognize(img, vi.fn(), session);
		await session.dispose();

		expect(pdfFacts.source).toBe('PDF');
		expect(pdfFacts.warnings.join(' ')).toContain('drei gescannten Seiten');
		expect(imgFacts).toMatchObject({ source: 'Scan', total: '49,90' });
		expect(createWorker).toHaveBeenCalledOnce();
		expect(workerRecognize).toHaveBeenCalledTimes(4);
		expect(terminate).toHaveBeenCalledOnce();
	});

	it('sniffs magic bytes so disguised non-PDF/non-image files are ignored safely', async () => {
		const fake = new File(['not a pdf'], 'fake.pdf', { type: 'application/pdf' });
		expect(await recognize(fake, vi.fn())).toMatchObject({ source: 'Manuell', evidence: [] });
		expect(getDocument).not.toHaveBeenCalled();
		expect(createWorker).not.toHaveBeenCalled();
	});
});
