/**
 * share.util 单元测试
 *
 * 覆盖：中英日与 emoji 的往返、空白/换行容错、前缀大小写、字段清洗与
 * 各类非法输入的报错、从夹杂文本中提取分享串。
 */

import { describe, it, expect } from 'vitest';
import {
    encodeShareLink,
    decodeShareLink,
    extractShareLink,
    SHARE_LINK_PREFIX,
    SHARE_LINK_MAX_LENGTH
} from '../share.util';

describe('encodeShareLink / decodeShareLink', () => {
    it('往返保留名称、URL、描述、分类名与 http 图标', () => {
        const link = encodeShareLink({
            name: 'GitHub',
            url: 'https://github.com',
            description: '代码托管',
            icon: 'https://favicon.im/github.com',
            categoryName: '开发工具'
        });

        expect(link.startsWith(SHARE_LINK_PREFIX)).toBe(true);
        expect(decodeShareLink(link)).toEqual({
            name: 'GitHub',
            url: 'https://github.com',
            description: '代码托管',
            icon: 'https://favicon.im/github.com',
            categoryName: '开发工具'
        });
    });

    it('兼容中文、日文与 emoji', () => {
        const link = encodeShareLink({
            name: '哔哩哔哩 🎬',
            url: 'https://www.bilibili.com',
            description: '视频弹幕网站 テスト',
            categoryName: '娱乐'
        });

        const decoded = decodeShareLink(link);
        expect(decoded.name).toBe('哔哩哔哩 🎬');
        expect(decoded.description).toBe('视频弹幕网站 テスト');
    });

    it('分享串不含 + / = 等需要 URL 转义的字符', () => {
        const link = encodeShareLink({ name: '测试站点??>>', url: 'https://a.com/?q=1&b=2' });
        const encoded = link.slice(SHARE_LINK_PREFIX.length);
        expect(encoded).toMatch(/^[A-Za-z0-9\-_]+$/);
    });

    it('容忍首尾空白、换行与前缀大小写差异', () => {
        const link = encodeShareLink({ name: 'A', url: 'https://a.com' });
        // 前缀大小写不敏感，但载荷是 base64url（大小写敏感），只改前缀
        const prefix = SHARE_LINK_PREFIX.toUpperCase();
        const messy = `\n  ${prefix}${link.slice(SHARE_LINK_PREFIX.length)}  \n`;
        expect(decodeShareLink(messy).name).toBe('A');
    });

    it('不写入 data: 内联图标', () => {
        const link = encodeShareLink({
            name: 'A',
            url: 'https://a.com',
            icon: 'data:image/png;base64,AAA'
        });
        expect(decodeShareLink(link).icon).toBeUndefined();
    });

    it('超长字段被截断', () => {
        const link = encodeShareLink({
            name: 'x'.repeat(200),
            url: 'https://a.com',
            description: 'y'.repeat(500),
            categoryName: 'z'.repeat(100)
        });
        const decoded = decodeShareLink(link);
        expect(decoded.name).toHaveLength(100);
        expect(decoded.description).toHaveLength(200);
        expect(decoded.categoryName).toHaveLength(50);
    });

    it('名称为空、链接为空或使用非 http 协议时拒绝编码', () => {
        expect(() => encodeShareLink({ name: '', url: 'https://a.com' })).toThrow('站点名称与链接不能为空');
        expect(() => encodeShareLink({ name: 'A', url: '  ' })).toThrow('站点名称与链接不能为空');
        expect(() => encodeShareLink({ name: 'A', url: 'javascript:alert(1)' })).toThrow('网站地址无效');
    });
});

describe('decodeShareLink 非法输入', () => {
    it('空串与前缀缺失', () => {
        expect(() => decodeShareLink('')).toThrow('请粘贴分享链接');
        expect(() => decodeShareLink('https://github.com')).toThrow('不是有效的分享链接');
    });

    it('前缀之后没有内容', () => {
        expect(() => decodeShareLink(SHARE_LINK_PREFIX)).toThrow('分享链接内容为空');
    });

    it('base64 损坏或内容不是 JSON', () => {
        expect(() => decodeShareLink(`${SHARE_LINK_PREFIX}@@@@`)).toThrow('分享链接格式不正确');
        const notJson = btoa('hello world').replace(/=+$/, '');
        expect(() => decodeShareLink(`${SHARE_LINK_PREFIX}${notJson}`)).toThrow('分享链接格式不正确');
    });

    it('版本不支持 / 缺字段 / 非 http 地址', () => {
        const encode = (value: unknown) =>
            `${SHARE_LINK_PREFIX}${btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`;

        expect(() => decodeShareLink(encode({ v: 2, n: 'A', u: 'https://a.com' }))).toThrow('版本不受支持');
        expect(() => decodeShareLink(encode({ v: 1, n: 'A' }))).toThrow('缺少站点名称或地址');
        expect(() => decodeShareLink(encode({ v: 1, n: 'A', u: 'file:///etc/passwd' }))).toThrow('网站地址无效');
    });

    it('整体超长时拒绝，避免误粘贴整篇文档', () => {
        const huge = `${SHARE_LINK_PREFIX}${'A'.repeat(SHARE_LINK_MAX_LENGTH)}`;
        expect(() => decodeShareLink(huge)).toThrow('分享链接过长');
    });
});

describe('extractShareLink', () => {
    it('从夹杂说明文字的粘贴内容中提取', () => {
        const link = encodeShareLink({ name: 'Bilibili', url: 'https://www.bilibili.com' });
        const text = `给你推荐这个站点：\n${link}\n一键导入即可。`;
        expect(extractShareLink(text)?.name).toBe('Bilibili');
    });

    it('找不到前缀时返回 null', () => {
        expect(extractShareLink('https://github.com')).toBeNull();
        expect(extractShareLink('')).toBeNull();
    });

    it('找到前缀但内容不合法时抛错', () => {
        expect(() => extractShareLink(`${SHARE_LINK_PREFIX}not-base64!!`)).toThrow();
    });
});
