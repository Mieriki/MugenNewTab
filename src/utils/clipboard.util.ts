/**
 * 剪贴板工具
 *
 * 浏览器对 Clipboard API 的支持并不一致：扩展页面可能因为没有焦点或缺少权限
 * 而拒绝 writeText，网页版在非安全上下文里也可能拿不到 navigator.clipboard。
 * 因此复制统一走「先 API、再 textarea + execCommand」两级回退，调用方只需要
 * 判断布尔返回值。
 *
 * 读取没有可靠的回退方案（execCommand('paste') 早已被禁用），拿不到时返回 null，
 * 由调用方提示用户手动 Ctrl+V。
 */

/** 用临时 textarea + execCommand 兜底复制 */
function copyWithTextarea(text: string): boolean {
    if (typeof document === 'undefined') return false;

    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.top = '0';
    textarea.style.opacity = '0';
    textarea.style.pointerEvents = 'none';
    document.body.appendChild(textarea);

    try {
        if (typeof textarea.select === 'function') {
            textarea.select();
        }
        return document.execCommand('copy');
    } catch {
        return false;
    } finally {
        document.body.removeChild(textarea);
    }
}

/**
 * 复制文本到剪贴板
 *
 * @returns 是否复制成功；失败时调用方应给出「请手动复制」的提示
 */
export async function copyText(text: string): Promise<boolean> {
    const value = text ?? '';
    if (!value) return false;

    try {
        if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(value);
            return true;
        }
    } catch {
        // 未聚焦 / 无权限 / 非安全上下文：继续走兜底方案
    }

    return copyWithTextarea(value);
}

/**
 * 从剪贴板读取文本
 *
 * @returns 读取失败或环境不支持时返回 null
 */
export async function readText(): Promise<string | null> {
    try {
        if (navigator.clipboard?.readText) {
            const value = await navigator.clipboard.readText();
            return typeof value === 'string' ? value : null;
        }
    } catch {
        // 缺少 clipboardRead 权限或被用户拒绝
    }
    return null;
}
