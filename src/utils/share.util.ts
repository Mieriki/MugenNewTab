/**
 * 站点分享串编解码工具
 *
 * 项目是纯前端扩展 + 网页版，没有后端也没有可托管的域名，因此「分享链接」不是
 * 真正的网址，而是一段自包含的文本：站点名、URL、描述、图标与分类名序列化后
 * 用 base64url 编码，前缀固定为 mugen-newtab://share/。
 *
 * 目标机器把整段文本粘贴进「导入分享链接」即可还原（协议前缀只是标识，浏览器不会
 * 为此注册处理器，所以分享串本身不可点击）。
 *
 * 安全与体积约束：
 * - URL 只接受 http / https，避免把 javascript: 之类的伪协议带进卡片
 * - 图标只接受 http(s) 地址，data: 内联图片不写入，防止分享串膨胀
 * - 各字段都有长度上限，超长输入（粘贴整篇文档）直接拒绝
 */

/** 分享串前缀 */
export const SHARE_LINK_PREFIX = 'mugen-newtab://share/';

/** 分享串最大长度，超过视为误粘贴 */
export const SHARE_LINK_MAX_LENGTH = 16 * 1024;

/** 字段长度上限 */
const MAX_NAME_LENGTH = 100;
const MAX_URL_LENGTH = 2048;
const MAX_DESCRIPTION_LENGTH = 200;
const MAX_ICON_LENGTH = 2048;
const MAX_CATEGORY_NAME_LENGTH = 50;

/** 编码前的最小输入（站点名与链接必填） */
export interface SharePayloadInput {
    name: string;
    url: string;
    description?: string;
    icon?: string;
    /** 分享者所在分类的名称，导入侧据此匹配或新建分类 */
    categoryName?: string;
}

/** 解码结果（已去掉首尾空白） */
export interface SharePayload {
    name: string;
    url: string;
    description?: string;
    icon?: string;
    categoryName?: string;
}

/** 分享串里实际承载的紧凑 JSON 结构 */
interface ShareWireData {
    /** 版本，便于后续扩展字段 */
    v: 1;
    n: string;
    u: string;
    d?: string;
    i?: string;
    c?: string;
}

/** 截断到最大长度，避免超长文本把分享串撑爆 */
function clamp(value: string, max: number): string {
    return value.length > max ? value.slice(0, max) : value;
}

/** 判断是否为 http(s) 地址 */
export function isHttpUrl(value: string): boolean {
    return /^https?:\/\//i.test(value.trim());
}

/** 图标只在是 http(s) 地址时参与分享 */
function sanitizeIcon(icon?: string): string | undefined {
    const value = (icon ?? '').trim();
    if (!value || !isHttpUrl(value) || value.length > MAX_ICON_LENGTH) {
        return undefined;
    }
    return value;
}

/** 字节数组转 base64url（无 padding） */
function bytesToBase64Url(bytes: Uint8Array): string {
    let binary = '';
    for (let i = 0; i < bytes.length; i += 1) {
        binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** base64url 转字节数组 */
function base64UrlToBytes(value: string): Uint8Array {
    const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
    const padding = (4 - (base64.length % 4)) % 4;
    const binary = atob(base64 + '='.repeat(padding));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
        bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
}

/** 校验从分享串读出的 URL：必须是 http(s) 且能被解析 */
function assertShareUrl(url: string): void {
    if (!isHttpUrl(url)) {
        throw new Error('分享链接中的网站地址无效');
    }
    try {
        new URL(url);
    } catch {
        throw new Error('分享链接中的网站地址无法解析');
    }
}

/**
 * 把站点编码为分享串
 *
 * @throws 站点名或链接为空、链接不是 http(s) 时抛错
 */
export function encodeShareLink(input: SharePayloadInput): string {
    const name = clamp((input.name ?? '').trim(), MAX_NAME_LENGTH);
    const url = clamp((input.url ?? '').trim(), MAX_URL_LENGTH);
    if (!name || !url) {
        throw new Error('站点名称与链接不能为空');
    }
    assertShareUrl(url);

    const data: ShareWireData = { v: 1, n: name, u: url };
    const description = clamp((input.description ?? '').trim(), MAX_DESCRIPTION_LENGTH);
    if (description) data.d = description;

    const icon = sanitizeIcon(input.icon);
    if (icon) data.i = icon;

    const categoryName = clamp((input.categoryName ?? '').trim(), MAX_CATEGORY_NAME_LENGTH);
    if (categoryName) data.c = categoryName;

    const encoded = bytesToBase64Url(new TextEncoder().encode(JSON.stringify(data)));
    const link = `${SHARE_LINK_PREFIX}${encoded}`;
    if (link.length > SHARE_LINK_MAX_LENGTH) {
        throw new Error('分享链接过长，无法生成');
    }
    return link;
}

/** 解析紧凑 JSON 为分享数据 */
function parseWireData(raw: string): SharePayload {
    let parsed: unknown;
    try {
        parsed = JSON.parse(raw);
    } catch {
        throw new Error('分享链接格式不正确');
    }

    if (!parsed || typeof parsed !== 'object') {
        throw new Error('分享链接格式不正确');
    }

    const data = parsed as Partial<ShareWireData>;
    if (data.v !== 1) {
        throw new Error('分享链接版本不受支持');
    }
    if (typeof data.n !== 'string' || typeof data.u !== 'string') {
        throw new Error('分享链接缺少站点名称或地址');
    }

    const name = data.n.trim();
    const url = data.u.trim();
    if (!name || !url) {
        throw new Error('分享链接缺少站点名称或地址');
    }
    if (name.length > MAX_NAME_LENGTH || url.length > MAX_URL_LENGTH) {
        throw new Error('分享链接内容超出长度限制');
    }
    assertShareUrl(url);

    const payload: SharePayload = { name, url };

    if (typeof data.d === 'string') {
        const description = data.d.trim();
        if (description) {
            payload.description = clamp(description, MAX_DESCRIPTION_LENGTH);
        }
    }

    if (typeof data.i === 'string') {
        const icon = sanitizeIcon(data.i);
        if (icon) payload.icon = icon;
    }

    if (typeof data.c === 'string') {
        const categoryName = clamp(data.c.trim(), MAX_CATEGORY_NAME_LENGTH);
        if (categoryName) payload.categoryName = categoryName;
    }

    return payload;
}

/**
 * 解码分享串
 *
 * @throws 前缀缺失、base64 损坏、字段不合法时抛出可直接展示的中文错误
 */
export function decodeShareLink(text: string): SharePayload {
    const compact = (text ?? '').replace(/\s+/g, '');
    if (!compact) {
        throw new Error('请粘贴分享链接');
    }
    if (compact.length > SHARE_LINK_MAX_LENGTH) {
        throw new Error('分享链接过长，请确认是否粘贴了其他内容');
    }
    if (!compact.toLowerCase().startsWith(SHARE_LINK_PREFIX)) {
        throw new Error('不是有效的分享链接');
    }

    const encoded = compact.slice(SHARE_LINK_PREFIX.length);
    if (!encoded) {
        throw new Error('分享链接内容为空');
    }

    let raw: string;
    try {
        raw = new TextDecoder().decode(base64UrlToBytes(encoded));
    } catch {
        throw new Error('分享链接格式不正确');
    }

    return parseWireData(raw);
}

/**
 * 从任意文本中提取分享串并解析
 *
 * 兼容聊天里「一句话 + 链接 + 一句话」的粘贴方式；找不到前缀时返回 null。
 *
 * @throws 找到前缀但内容不合法时抛错
 */
export function extractShareLink(text: string): SharePayload | null {
    if (!text) return null;

    // 链接可能被邮件客户端折行，先去掉空白再按前缀定位
    const compact = text.replace(/\s+/g, '');
    const match = compact.match(/mugen-newtab:\/\/share\/[A-Za-z0-9\-_]+/i);
    if (!match) return null;

    return decodeShareLink(match[0]);
}
