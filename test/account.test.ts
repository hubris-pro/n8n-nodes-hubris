import { describe, expect, it } from 'vitest';
import { getCredits, getTransactions, getUsage, isoTime, usageQuery } from '../nodes/Hubris/operations/account';
import { fakeCtx, path } from './fake-ctx';
import type { SentRequest } from './fake-ctx';

describe('Get Usage', () => {
	it('sends a period shortcut with granularity and grouping', () => {
		expect(usageQuery('7d', '', '', { granularity: 'day', group_by: 'model', key_id: '' })).toEqual({
			qs: { period: '7d', granularity: 'day', group_by: 'model' },
		});
	});

	it('sends from and to as ISO 8601 with a time zone for a custom range', () => {
		expect(usageQuery('custom', '2026-12-01T00:00:00Z', '2026-12-20T23:59:59Z', {})).toEqual({
			qs: { from: '2026-12-01T00:00:00.000Z', to: '2026-12-20T23:59:59.000Z' },
		});
		expect(usageQuery('custom', '2026-12-20T00:00:00Z', '2026-12-01T00:00:00Z', {}).issue?.message).toBe("'From' must be before 'To'");
		expect(usageQuery('custom', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z', {}).issue?.message).toBe("'From' must be before 'To'");
		expect(usageQuery('custom', '2025-01-01T00:00:00Z', '2026-12-01T00:00:00Z', {}).issue?.message).toBe(
			"The range from 'From' to 'To' is longer than 365 days",
		);
		expect(usageQuery('custom', '', '2026-12-01T00:00:00Z', {}).issue?.message).toBe("'From' and 'To' are required for a custom range");
		expect(isoTime('not a date', 'To').issue?.message).toBe("'To' is not a date and time");
	});

	it('calls GET /usage with the query', async () => {
		const { ctx, sent } = fakeCtx({ period: 'mtd', options: { granularity: 'hour' } }, () => ({ body: { object: 'usage', totals: { cost_rub: 1.5 } } }));
		const [item] = await getUsage(ctx, 0);
		expect(path(sent[0])).toBe('/usage');
		expect(sent[0].method).toBe('GET');
		expect(sent[0].qs).toEqual({ period: 'mtd', granularity: 'hour' });
		expect(item.json).toEqual({ object: 'usage', totals: { cost_rub: 1.5 } });
	});
});

describe('dates without a zone', () => {
	it('are read in the workflow time zone', () => {
		expect(isoTime('2026-12-01T00:00:00', 'From', 'Europe/Moscow').iso).toBe('2026-11-30T21:00:00.000Z');
		expect(isoTime('2026-07-01T12:30:00', 'From', 'America/New_York').iso).toBe('2026-07-01T16:30:00.000Z');
		expect(isoTime('2026-12-01', 'From', 'Asia/Novosibirsk').iso).toBe('2026-11-30T17:00:00.000Z');
		expect(isoTime('2026-12-01T00:00:00+03:00', 'From', 'America/New_York').iso).toBe('2026-11-30T21:00:00.000Z');
		expect(isoTime('2026-12-01T00:00:00', 'From').iso).toBe('2026-12-01T00:00:00.000Z');
	});

	it('go to GET /usage converted with the workflow time zone', async () => {
		const { ctx, sent } = fakeCtx(
			{ __timezone: 'Europe/Moscow', period: 'custom', from: '2026-12-01T00:00:00', to: '2026-12-02T00:00:00', options: {} },
			() => ({ body: { object: 'usage' } }),
		);
		await getUsage(ctx, 0);
		expect(sent[0].qs).toEqual({ from: '2026-11-30T21:00:00.000Z', to: '2026-12-01T21:00:00.000Z' });
	});

	it('stop the node before the request when the range is wrong', async () => {
		const { ctx, sent } = fakeCtx({ period: 'custom', from: '2026-12-02T00:00:00Z', to: '2026-12-01T00:00:00Z', options: {} }, () => ({ body: {} }));
		await expect(getUsage(ctx, 0)).rejects.toThrow("'From' must be before 'To'");
		expect(sent).toHaveLength(0);
	});
});

describe('Get Credits', () => {
	it('adds rubles to the balances in kopecks', async () => {
		const { ctx, sent } = fakeCtx({}, () => ({ body: { data: { balance_kopecks: 123456, bonus_balance_kopecks: 5000, currency: 'RUB' } } }));
		const [item] = await getCredits(ctx, 0);
		expect(path(sent[0])).toBe('/credits');
		expect(item.json).toEqual({ balance_kopecks: 123456, bonus_balance_kopecks: 5000, currency: 'RUB', balance_rub: 1234.56, bonus_balance_rub: 50 });
	});
});

describe('Get Transactions', () => {
	const rows = Array.from({ length: 230 }, (_, n) => ({ id: `t${n}`, type: 'usage', amount_kopecks: -n, balance_after_kopecks: 1000 - n }));
	const route = (req: SentRequest) => {
		const offset = Number(req.qs?.offset ?? 0);
		const limit = Number(req.qs?.limit ?? 50);
		return { body: { object: 'list', data: rows.slice(offset, offset + limit), has_more: offset + limit < rows.length } };
	};

	it('pages through everything with Return All, 100 at a time', async () => {
		const { ctx, sent } = fakeCtx({ returnAll: true, filters: { type: 'usage', from: '2026-12-01T00:00:00Z' } }, route);
		const items = await getTransactions(ctx, 0);
		expect(items).toHaveLength(230);
		expect(sent.map((r) => [r.qs?.offset, r.qs?.limit])).toEqual([
			[0, 100],
			[100, 100],
			[200, 100],
		]);
		expect(sent[0].qs).toMatchObject({ type: 'usage', from: '2026-12-01T00:00:00.000Z' });
		expect(typeof sent[0].qs?.to).toBe('string');
		expect(new Set(sent.map((r) => r.qs?.to)).size).toBe(1);
		expect(items[5].json).toMatchObject({ id: 't5', amount_rub: -0.05, balance_after_rub: 9.95 });
	});

	it('says how to narrow the list when the API limit stops the paging', async () => {
		const { ctx } = fakeCtx({ returnAll: true, filters: {} }, (req) =>
			Number(req.qs?.offset) >= 200 ? { statusCode: 429, body: { error: { message: 'rate limit', type: 'rate_limit', code: 'rate_limited' } } } : route(req),
		);
		await expect(getTransactions(ctx, 0)).rejects.toThrow('The transaction list hit the API limit of 60 pages a minute after 200 transactions');
	});

	it('stops at the limit', async () => {
		const { ctx, sent } = fakeCtx({ returnAll: false, limit: 120, filters: {} }, route);
		const items = await getTransactions(ctx, 0);
		expect(items).toHaveLength(120);
		expect(sent.map((r) => [r.qs?.offset, r.qs?.limit])).toEqual([
			[0, 100],
			[100, 20],
		]);
	});
});
