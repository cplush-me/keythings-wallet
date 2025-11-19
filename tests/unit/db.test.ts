import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { db } from '~/lib/db';

describe('IndexedDB Schema', () => {
    beforeEach(async () => {
        await db.open();
        await db.history.clear();
        await db.tokens.clear();
    });

    afterEach(async () => {
        await db.history.clear();
        await db.tokens.clear();
    });

    it('should have the correct tables', () => {
        const tableNames = db.tables.map(t => t.name);
        expect(tableNames).toContain('history');
        expect(tableNames).toContain('tokens');
    });

    it('should allow adding and retrieving history items', async () => {
        const item = {
            network: 'test' as const,
            accountAddress: 'test-addr',
            timestamp: 1234567890,
            data: { some: 'data' },
            fingerprint: 'test-fingerprint'
        };

        const id = await db.history.add(item);
        const retrieved = await db.history.get(id);
        expect(retrieved).toMatchObject(item);
        expect(retrieved?.id).toBe(id);
    });

    it('should query by network and accountAddress', async () => {
        const item1 = {
            network: 'main' as const,
            accountAddress: 'addr1',
            timestamp: 100,
            data: {},
            fingerprint: 'fp1'
        };
        const item2 = {
            network: 'main' as const,
            accountAddress: 'addr1',
            timestamp: 200,
            data: {},
            fingerprint: 'fp2'
        };
        const item3 = {
            network: 'test' as const,
            accountAddress: 'addr1',
            timestamp: 300,
            data: {},
            fingerprint: 'fp3'
        };

        await db.history.bulkAdd([item1, item2, item3]);

        const results = await db.history
            .where('[network+accountAddress]')
            .equals(['main', 'addr1'])
            .toArray();

        expect(results).toHaveLength(2);
        expect(results.map(r => r.fingerprint)).toEqual(expect.arrayContaining(['fp1', 'fp2']));
    });
});
