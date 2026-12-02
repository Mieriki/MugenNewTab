<script setup lang="ts">
/**
 * ShareImportModal - 导入分享链接
 *
 * 把对方复制出来的 mugen-newtab://share/... 文本还原成站点：
 * 粘贴 → 本地解析出预览（名称 / 域名 / 描述 / 图标）→ 选择目标分类 → 确认导入。
 *
 * 设计要点：
 * - 解析是纯前端即时完成的，粘贴后立刻能看到对方分享的是什么，避免误粘贴写入脏数据
 * - 目标分类默认沿用分享者的分类名（同名复用、没有同名则新建），也可以改选已有分类
 * - 判重与添加站点表单一致：同 URL 已存在时直接禁止导入并说明在哪个分类
 * - 「从剪贴板读取」只是便利入口，缺少 clipboardRead 权限时引导手动 Ctrl+V
 */
import { computed, ref, watch } from 'vue';
import ModalOverlay from '@/components/common/ModalOverlay.vue';
import BaseButton from '@/components/common/BaseButton.vue';
import IconSvg from '@/components/icon/IconSvg.vue';
import { useDataManager } from '@/composables/useDataManager';
import { useToast } from '@/composables/useToast';
import { readText } from '@/utils/clipboard.util';
import { extractShareLink, type SharePayload } from '@/utils/share.util';
import { normalizeNameKey } from '@/utils/name.util';
import { normalizeUrl, buildFaviconUrl } from '@/utils/url.util';
import type { AppItem } from '@/types/app';

/** 新建分类选项的特殊值 */
const NEW_CATEGORY_VALUE = '__new__';

/** 默认图标占位 */
const DEFAULT_ICON = './image/icons/site.svg';

export interface ShareImportModalProps {
    /** 是否显示模态框（支持 v-model） */
    modelValue: boolean;
    /** 外部预填的分享文本（页面 Ctrl+V 时传入） */
    initialText?: string;
}

const props = withDefaults(defineProps<ShareImportModalProps>(), {
    initialText: ''
});

const emit = defineEmits<{
    (e: 'update:modelValue', value: boolean): void;
    /** 导入成功，回传最终 AppItem */
    (e: 'imported', app: AppItem): void;
}>();

const { userCategories, addApp, addCategory, findAppByUrl, getCategoryById } = useDataManager();
const { success, error } = useToast();

const text = ref('');
const parseError = ref('');
const payload = ref<SharePayload | null>(null);
const categoryId = ref('');
const isSubmitting = ref(false);
const textareaRef = ref<HTMLTextAreaElement | null>(null);

const isOpen = computed({
    get: () => props.modelValue,
    set: (value) => emit('update:modelValue', value)
});

/** 分享者所在分类名 */
const sharedCategoryName = computed(() => payload.value?.categoryName ?? '');

/** 归一后的分享分类名是否已存在同名分类 */
const matchedCategory = computed(() => {
    const name = sharedCategoryName.value;
    if (!name) return undefined;
    const key = normalizeNameKey(name);
    return userCategories.value.find((category) => normalizeNameKey(category.name) === key);
});

/** 是否提供了「新建分类」选项 */
const canCreateCategory = computed(() => !!sharedCategoryName.value && !matchedCategory.value);

const duplicateApp = computed(() => {
    const url = payload.value?.url;
    if (!url) return undefined;
    return findAppByUrl(url);
});

const duplicateCategoryName = computed(() => {
    const duplicate = duplicateApp.value;
    if (!duplicate) return '';
    return getCategoryById(duplicate.category)?.name ?? '未分类';
});

/** 预览用域名 */
const hostLabel = computed(() => {
    const url = payload.value?.url;
    if (!url) return '';
    try {
        return new URL(url).host.replace(/^www\./, '');
    } catch {
        return url;
    }
});

/** 预览图标：分享携带的图标，缺失时按域名现取 favicon */
const previewIcon = computed(() => {
    const data = payload.value;
    if (!data) return '';
    return data.icon ?? buildFaviconUrl(data.url) ?? '';
});

/** 解析当前输入，结果写入 payload / parseError */
function parseInput(): void {
    payload.value = null;
    parseError.value = '';
    categoryId.value = '';

    const raw = text.value.trim();
    if (!raw) return;

    try {
        const parsed = extractShareLink(raw);
        if (!parsed) {
            parseError.value = '未识别到分享链接，请确认已完整复制';
            return;
        }
        payload.value = parsed;

        // 目标分类：同名分类优先，其次新建，最后退到第一个分类
        const matched = userCategories.value.find(
            (category) =>
                !!parsed.categoryName &&
                normalizeNameKey(category.name) === normalizeNameKey(parsed.categoryName)
        );
        if (matched) {
            categoryId.value = matched.id;
        } else if (parsed.categoryName) {
            categoryId.value = NEW_CATEGORY_VALUE;
        } else {
            categoryId.value = userCategories.value[0]?.id ?? '';
        }
    } catch (err) {
        parseError.value = err instanceof Error ? err.message : '分享链接解析失败';
    }
}

/** 从剪贴板读取 */
async function pasteFromClipboard(): Promise<void> {
    const value = await readText();
    if (!value) {
        error('无法读取剪贴板，请手动粘贴');
        return;
    }
    text.value = value;
    parseInput();
    if (payload.value) {
        success('已从剪贴板读取分享链接');
    }
}

/** 关闭并重置 */
function close(): void {
    isOpen.value = false;
}

async function handleImport(): Promise<void> {
    const data = payload.value;
    if (!data) return;
    if (duplicateApp.value) return;

    isSubmitting.value = true;
    try {
        let targetCategoryId = categoryId.value;

        if (targetCategoryId === NEW_CATEGORY_VALUE) {
            if (!sharedCategoryName.value) {
                throw new Error('请选择目标分类');
            }
            const created = await addCategory({ name: sharedCategoryName.value });
            targetCategoryId = created.id;
        }
        if (!targetCategoryId) {
            throw new Error('请选择目标分类');
        }

        const url = normalizeUrl(data.url);
        const app = await addApp({
            name: data.name,
            url,
            category: targetCategoryId,
            description: data.description,
            icon: data.icon ?? buildFaviconUrl(url) ?? undefined,
            hidden: false
        });

        success(`已导入「${data.name}」`);
        emit('imported', app);
        isOpen.value = false;
    } catch (err) {
        error(err instanceof Error ? err.message : '导入失败');
    } finally {
        isSubmitting.value = false;
    }
}

/** 打开时重置并填入文本 */
watch(
    () => props.modelValue,
    (visible) => {
        if (!visible) return;
        text.value = props.initialText ?? '';
        parseInput();
    },
    { immediate: true }
);

/**
 * 弹窗可见后再聚焦输入框
 *
 * ModalOverlay 的 afterEnter 在打开后 10ms 就发出，而遮罩的入场过渡会先保持
 * visibility: hidden 两三帧，此时 focus() 会被浏览器忽略。这里逐帧重试直到
 * 真正拿到焦点，再全选已有内容，方便用户直接覆盖粘贴。
 */
async function handleAfterEnter(): Promise<void> {
    for (let attempt = 0; attempt < 10; attempt += 1) {
        const el = textareaRef.value;
        if (!el) return;
        el.focus();
        if (document.activeElement === el) {
            el.select();
            return;
        }
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    }
}

// 外部通过粘贴触发的预填：弹窗已打开时也要更新
watch(
    () => props.initialText,
    (value) => {
        if (!props.modelValue || !value) return;
        text.value = value;
        parseInput();
    }
);
</script>

<template>
    <ModalOverlay
        :model-value="modelValue"
        title="导入分享链接"
        :max-width="520"
        close-on-overlay
        @update:model-value="emit('update:modelValue', $event)"
        @after-enter="handleAfterEnter"
    >
        <div class="share-import">
            <div class="share-import__field">
                <label class="share-import__label" for="share-import-text">
                    分享链接
                </label>
                <textarea
                    id="share-import-text"
                    ref="textareaRef"
                    v-model="text"
                    class="share-import__textarea"
                    rows="3"
                    spellcheck="false"
                    placeholder="粘贴对方复制的分享链接（mugen-newtab://share/...）"
                    @input="parseInput"
                    @paste="parseInput"
                />
                <div class="share-import__hint-row">
                    <span class="share-import__hint">
                        链接来自「右键站点 → 复制分享链接」，只包含这一个站点。
                    </span>
                    <BaseButton variant="text" size="small" @click="pasteFromClipboard">
                        <template #icon>
                            <IconSvg name="copy" :size="14" monochrome />
                        </template>
                        从剪贴板读取
                    </BaseButton>
                </div>
            </div>

            <p v-if="parseError" class="share-import__error">{{ parseError }}</p>

            <div v-if="payload" class="share-import__preview">
                <div class="share-preview">
                    <span class="share-preview__icon">
                        <IconSvg
                            :src="previewIcon"
                            name="site"
                            :fallback="DEFAULT_ICON"
                            :size="32"
                            alt=""
                        />
                    </span>
                    <span class="share-preview__text">
                        <span class="share-preview__name">{{ payload.name }}</span>
                        <span class="share-preview__host">{{ hostLabel }}</span>
                    </span>
                </div>

                <p v-if="payload.description" class="share-preview__description">
                    {{ payload.description }}
                </p>

                <div class="share-import__field">
                    <label class="share-import__label" for="share-import-category">
                        导入到分类
                    </label>
                    <select
                        id="share-import-category"
                        v-model="categoryId"
                        class="share-import__select"
                    >
                        <option value="" disabled>请选择分类</option>
                        <option
                            v-for="category in userCategories"
                            :key="category.id"
                            :value="category.id"
                        >
                            {{ category.name }}
                        </option>
                        <option v-if="canCreateCategory" :value="NEW_CATEGORY_VALUE">
                            ＋ 新建分类「{{ sharedCategoryName }}」
                        </option>
                    </select>
                </div>

                <p v-if="duplicateApp" class="share-import__warning">
                    <IconSvg name="warning" :size="14" monochrome alt="" />
                    <span>
                        该网站已存在：{{ duplicateApp.name }}（分类：{{ duplicateCategoryName }}），无需重复导入
                    </span>
                </p>
            </div>
        </div>

        <template #footer>
            <BaseButton variant="text" @click="close">取消</BaseButton>
            <BaseButton
                variant="primary"
                :disabled="!payload || !!duplicateApp || !categoryId"
                :loading="isSubmitting"
                @click="handleImport"
            >
                导入
            </BaseButton>
        </template>
    </ModalOverlay>
</template>

<style scoped lang="scss">
@use '@/styles/variables' as *;
@use '@/styles/mixins' as *;

.share-import {
    display: flex;
    flex-direction: column;
    gap: var(--ui-space-4);
}

.share-import__field {
    display: flex;
    flex-direction: column;
    gap: var(--ui-space-2);
}

.share-import__label {
    font-size: var(--ui-font-small);
    font-weight: 600;
    letter-spacing: var(--ui-track-tight);
    color: var(--ui-ink);
}

// 分享串很长且不能被折行破坏语义，等宽字体 + 可滚动更易核对
.share-import__textarea {
    width: 100%;
    min-height: 72px;
    padding: var(--ui-space-2) var(--ui-space-3);
    border: 1px solid var(--ui-hairline-strong);
    border-radius: var(--ui-radius-md);
    background: var(--ui-panel);
    color: var(--ui-ink);
    font-family: var(--ui-font-mono, monospace);
    font-size: var(--ui-font-caption);
    line-height: 1.5;
    resize: vertical;
    outline: none;
    @include ui-transition(border-color, box-shadow);

    &::placeholder {
        color: var(--ui-muted-soft);
        font-family: inherit;
    }

    &:focus {
        border-color: var(--ui-accent);
        box-shadow: 0 0 0 3px var(--ui-accent-softer);
    }
}

.share-import__hint-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--ui-space-3);
}

.share-import__hint {
    @include ui-description;
    color: var(--ui-muted-soft);
}

.share-import__error {
    margin: 0;
    font-size: var(--ui-font-caption);
    line-height: 1.45;
    color: var(--ui-danger);
}

.share-import__preview {
    display: flex;
    flex-direction: column;
    gap: var(--ui-space-3);
    padding: var(--ui-space-3);
    border: 1px solid var(--ui-hairline);
    border-radius: var(--ui-radius-lg);
    background: var(--ui-sunken);
}

.share-preview {
    display: flex;
    align-items: center;
    gap: var(--ui-space-3);
}

.share-preview__icon {
    @include flex-center(row, 0);
    width: 44px;
    height: 44px;
    flex-shrink: 0;
    border: 1px solid var(--ui-hairline);
    border-radius: var(--ui-radius-md);
    background: var(--ui-panel);
    overflow: hidden;
}

.share-preview__text {
    display: flex;
    flex-direction: column;
    min-width: 0;
    gap: 2px;
}

.share-preview__name {
    font-size: var(--ui-font-subtitle);
    font-weight: 600;
    color: var(--ui-ink);
    letter-spacing: var(--ui-track-tight);
    @include text-ellipsis;
}

.share-preview__host {
    font-size: var(--ui-font-caption);
    color: var(--ui-muted);
    @include text-ellipsis;
}

.share-preview__description {
    margin: 0;
    font-size: var(--ui-font-caption);
    line-height: 1.5;
    color: var(--ui-muted);
    @include line-clamp(2);
}

.share-import__select {
    width: 100%;
    min-height: 36px;
    padding: 0 var(--ui-space-3);
    border: 1px solid var(--ui-hairline-strong);
    border-radius: var(--ui-radius-md);
    background: var(--ui-panel);
    color: var(--ui-ink);
    font-size: var(--ui-font-body);
    font-family: inherit;
    outline: none;
    cursor: pointer;
    @include ui-transition(border-color);

    &:focus {
        border-color: var(--ui-accent);
        box-shadow: 0 0 0 3px var(--ui-accent-softer);
    }
}

.share-import__warning {
    display: flex;
    align-items: flex-start;
    gap: var(--ui-space-2);
    margin: 0;
    padding: var(--ui-space-2) var(--ui-space-3);
    border: 1px solid color-mix(in srgb, var(--md-sys-color-tertiary) 28%, transparent);
    border-radius: var(--ui-radius-md);
    background: var(--md-sys-color-tertiary-container);
    color: var(--md-sys-color-on-tertiary-container);
    font-size: var(--ui-font-caption);
    line-height: 1.5;

    :deep(.icon-svg) {
        margin-top: 1px;
        flex-shrink: 0;
        color: inherit;
    }
}
</style>
