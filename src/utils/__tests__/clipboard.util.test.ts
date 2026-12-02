/**
 * clipboard.util 单元测试
 *
 * 覆盖：Clipboard API 成功、API 缺失时走 textarea + execCommand 回退、
 * 两种方式都失败时返回 false，以及读取失败返回 null。
 */

import { describe, it, expect, vi, afterEach } from 'vitest';
import { copyText, readText } from '../clipboard.util';

afterEach(() => {
    vi.restoreAllMocks();
    Object.assign(navigator, { clipboard: undefined });
});

describe('copyText', () => {
    it('优先使用 navigator.clipboard.writeText', async () => {
        const writeText = vi.fn(async () => undefined);
        Object.assign(navigator, { clipboard: { writeText } });

        await expect(copyText('hello')).resolves.toBe(true);
        expect(writeText).toHaveBeenCalledWith('hello');
    });

    it('Clipboard API 拒绝时退回 textarea + execCommand', async () => {
        const writeText = vi.fn(async () => {
            throw new Error('denied');
        });
        Object.assign(navigator, { clipboard: { writeText } });
        const execCommand = vi.fn(() => true);
        Object.assign(document, { execCommand });

        await expect(copyText('fallback')).resolves.toBe(true);
        expect(execCommand).toHaveBeenCalledWith('copy');
    });

    it('两种方式都不可用时返回 false', async () => {
        Object.assign(navigator, { clipboard: undefined });
        Object.assign(document, { execCommand: vi.fn(() => false) });

        await expect(copyText('x')).resolves.toBe(false);
    });

    it('空文本不做任何操作', async () => {
        const writeText = vi.fn(async () => undefined);
        Object.assign(navigator, { clipboard: { writeText } });

        await expect(copyText('')).resolves.toBe(false);
        expect(writeText).not.toHaveBeenCalled();
    });
});

describe('readText', () => {
    it('读取成功返回文本', async () => {
        Object.assign(navigator, { clipboard: { readText: async () => 'shared' } });
        await expect(readText()).resolves.toBe('shared');
    });

    it('缺少 API 或读取被拒绝时返回 null', async () => {
        Object.assign(navigator, { clipboard: undefined });
        await expect(readText()).resolves.toBeNull();

        Object.assign(navigator, {
            clipboard: {
                readText: async () => {
                    throw new Error('denied');
                }
            }
        });
        await expect(readText()).resolves.toBeNull();
    });
});
