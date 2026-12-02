import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mount } from '@vue/test-utils';
import { nextTick, computed } from 'vue';
import ShareImportModal from '../ShareImportModal.vue';
import { useDataManager } from '@/composables/useDataManager';
import { useToast } from '@/composables/useToast';
import { encodeShareLink } from '@/utils/share.util';
import type { AppItem, Category } from '@/types/app';

vi.mock('@/composables/useDataManager');
vi.mock('@/composables/useToast');

const mockCategories = [
    { id: 'dev', name: '开发工具', icon: './image/icons/code.svg' },
    { id: 'media', name: '娱乐媒体', icon: './image/icons/heart.svg' },
];

function createMockDataManager(overrides: Record<string, unknown> = {}) {
    return {
        userCategories: computed(() => mockCategories),
        addApp: vi.fn(async (input: Partial<AppItem>) => ({ ...input, id: 'app_new' } as AppItem)),
        addCategory: vi.fn(async (input: { name: string }) => ({
            id: 'cat_new',
            name: input.name,
            icon: './image/icons/folder.svg',
        })),
        findAppByUrl: vi.fn((_url?: string): AppItem | undefined => undefined),
        getCategoryById: vi.fn((id: string): Category | undefined => mockCategories.find((c) => c.id === id)),
        ...overrides,
    };
}

function createMockToast() {
    return { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn(), show: vi.fn() };
}

async function wait(ms = 20) {
    await new Promise((resolve) => setTimeout(resolve, ms));
    await nextTick();
}

describe('ShareImportModal', () => {
    let dataManager: ReturnType<typeof createMockDataManager>;
    let toast: ReturnType<typeof createMockToast>;

    beforeEach(() => {
        document.body.innerHTML = '';
        dataManager = createMockDataManager();
        toast = createMockToast();
        vi.mocked(useDataManager).mockReturnValue(dataManager as unknown as ReturnType<typeof useDataManager>);
        vi.mocked(useToast).mockReturnValue(toast as unknown as ReturnType<typeof useToast>);
    });

    afterEach(() => {
        document.body.innerHTML = '';
        document.body.style.overflow = '';
        vi.clearAllMocks();
    });

    function mountModal(props: Record<string, unknown> = {}) {
        return mount(ShareImportModal, {
            props: { modelValue: true, ...props },
            attachTo: document.body,
        });
    }

    async function setText(text: string) {
        const textarea = document.querySelector('textarea') as HTMLTextAreaElement;
        textarea.value = text;
        textarea.dispatchEvent(new Event('input', { bubbles: true }));
        await wait();
    }

    it('粘贴合法分享串后展示预览与目标分类', async () => {
        const link = encodeShareLink({
            name: 'GitHub',
            url: 'https://github.com',
            description: '代码托管',
            categoryName: '开发工具',
        });
        mountModal();
        await wait();
        await setText(link);

        expect(document.querySelector('.share-preview__name')?.textContent).toBe('GitHub');
        expect(document.querySelector('.share-preview__host')?.textContent).toBe('github.com');
        expect(document.querySelector('.share-preview__description')?.textContent).toContain('代码托管');
        expect((document.querySelector('#share-import-category') as HTMLSelectElement).value).toBe('dev');
        expect(document.querySelector('.share-import__error')).toBeNull();
    });

    it('非法内容给出错误提示，且导入按钮不可用', async () => {
        mountModal();
        await wait();
        await setText('https://github.com');

        expect(document.querySelector('.share-import__error')?.textContent).toContain('未识别到分享链接');
        const importButton = Array.from(document.querySelectorAll('.mnt-base-button'))
            .find((btn) => btn.textContent?.includes('导入')) as HTMLButtonElement | undefined;
        expect(importButton?.disabled).toBe(true);
    });

    it('导入时按分享的分类名匹配已有分类并调用 addApp', async () => {
        const link = encodeShareLink({
            name: 'GitHub',
            url: 'https://github.com',
            categoryName: '开发工具',
        });
        const wrapper = mountModal();
        await wait();
        await setText(link);

        const importButton = Array.from(document.querySelectorAll('.mnt-base-button'))
            .find((btn) => btn.textContent?.includes('导入')) as HTMLButtonElement;
        importButton.click();
        await wait();

        expect(dataManager.addApp).toHaveBeenCalledWith(
            expect.objectContaining({ name: 'GitHub', url: 'https://github.com', category: 'dev' })
        );
        expect(dataManager.addCategory).not.toHaveBeenCalled();
        expect(toast.success).toHaveBeenCalledWith('已导入「GitHub」');
        expect(wrapper.emitted('imported')).toHaveLength(1);
        expect(wrapper.emitted('update:modelValue')).toContainEqual([false]);
        wrapper.unmount();
    });

    it('分类名不存在时新建分类后再导入', async () => {
        const link = encodeShareLink({
            name: 'A',
            url: 'https://a.com',
            categoryName: '分享来的分类',
        });
        mountModal();
        await wait();
        await setText(link);

        expect((document.querySelector('#share-import-category') as HTMLSelectElement).value).toBe('__new__');

        const importButton = Array.from(document.querySelectorAll('.mnt-base-button'))
            .find((btn) => btn.textContent?.includes('导入')) as HTMLButtonElement;
        importButton.click();
        await wait();

        expect(dataManager.addCategory).toHaveBeenCalledWith({ name: '分享来的分类' });
        expect(dataManager.addApp).toHaveBeenCalledWith(
            expect.objectContaining({ category: 'cat_new' })
        );
    });

    it('站点已存在时显示警告并禁用导入', async () => {
        dataManager.findAppByUrl.mockReturnValue({
            id: 'app_1',
            name: 'GitHub',
            url: 'https://github.com',
            category: 'dev',
        });
        const link = encodeShareLink({ name: 'GitHub', url: 'https://github.com' });
        mountModal();
        await wait();
        await setText(link);

        expect(document.querySelector('.share-import__warning')?.textContent).toContain('开发工具');
        const importButton = Array.from(document.querySelectorAll('.mnt-base-button'))
            .find((btn) => btn.textContent?.includes('导入')) as HTMLButtonElement;
        expect(importButton.disabled).toBe(true);
    });

    it('initialText 预填后直接解析', async () => {
        const link = encodeShareLink({ name: 'Bilibili', url: 'https://www.bilibili.com' });
        mountModal({ initialText: link });
        await wait();

        expect((document.querySelector('textarea') as HTMLTextAreaElement).value).toBe(link);
        expect(document.querySelector('.share-preview__name')?.textContent).toBe('Bilibili');
        expect((document.activeElement as HTMLElement | null)?.tagName).toBe('TEXTAREA');
    });

    it('addApp 失败时提示错误且不关闭弹窗', async () => {
        dataManager.addApp.mockRejectedValue(new Error('存储写入失败'));
        const link = encodeShareLink({ name: 'A', url: 'https://a.com' });
        const wrapper = mountModal();
        await wait();
        await setText(link);

        const importButton = Array.from(document.querySelectorAll('.mnt-base-button'))
            .find((btn) => btn.textContent?.includes('导入')) as HTMLButtonElement;
        importButton.click();
        await wait();

        expect(toast.error).toHaveBeenCalledWith('存储写入失败');
        expect(wrapper.emitted('update:modelValue')).toBeUndefined();
        wrapper.unmount();
    });
});
