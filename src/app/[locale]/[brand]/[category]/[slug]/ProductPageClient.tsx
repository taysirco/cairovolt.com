'use client';
import { flushSync } from 'react-dom';
import { trackViewItem, trackAddToCart, trackWhatsappClick } from '@/lib/analytics';
import { ttqViewContent } from '@/lib/tiktokPixel';
import { oaiContentsViewed } from '@/lib/openai-ads/pixel';

import Link from 'next/link';
import { ProductImage } from '@/components/ui/ProductImage';
import { useTranslations } from 'next-intl';
import { useState, useEffect, useRef, useMemo, useSyncExternalStore } from 'react';
import dynamic from 'next/dynamic';
import { useCart } from '@/context/CartContext';
import ProductGuarantees from '@/components/products/ProductGuarantees';
import BenchTestSection from '@/components/products/BenchTestSection';
import CollapsibleSection from '@/components/products/CollapsibleSection';
import SiblingQuickCompare from '@/components/products/SiblingQuickCompare';
import type { SiblingComparisonData } from '@/lib/sibling-comparisons';
import type { BenchTest } from '@/data/details/_types';
import BrandVerification from '@/components/UX/BrandVerification';
import OpenInBrowserBanner from '@/components/OpenInBrowserBanner';
import WhatsAppNudge from '@/components/WhatsAppNudge';
import type { AggregateRating, Review } from '@/components/reviews/VerifiedReviews';
import type { RegionalStats } from '@/lib/bosta';
import type { ProductVariant, ProductColorVariant } from '@/lib/static-products';
import ColorVariantSelector from '@/components/products/ColorVariantSelector';
import ProductSectionTabs, { type ProductSectionTabItem } from '@/components/products/ProductSectionTabs';
import {
    getBrandDisplayName,
    localizeArabicFields,
    localizeArabicBrandContent,
    localizeArabicBrandHtml,
    localizeArabicBrandNames,
} from '@/lib/arabic-brand-names';
import {
    isRecallAffectedSlug,
    isRecallPurchaseBlockedSlug,
    RECALL_STOCK_VERIFIED_OUTSIDE_SCOPE,
} from '@/lib/merchant-product-data';

// Lazy Load Heavy Components
const VerifiedReviews = dynamic(() => import('@/components/reviews/VerifiedReviews'), {
    loading: () => <div className="h-96 bg-gray-50 dark:bg-gray-800 rounded-2xl animate-pulse my-8" />,
});

// Content-bearing sections stay dynamic() for code-splitting but WITHOUT
// ssr:false — their HTML (variant picker, cross-sell links, comparison table,
// expert opinion) now arrives server-rendered, so crawlers see the content and
// slow connections get no pop-in. All of them render purely from props/context
// with zero window/document access at render time.
const RelatedProducts = dynamic(() => import('@/components/products/RelatedProducts'));

const BundleSelector = dynamic(() => import('@/components/products/BundleSelector'), {
    loading: () => <div className="h-64 bg-gray-50 dark:bg-gray-800 rounded-2xl animate-pulse my-8" />,
});

const ProductComparisonTable = dynamic(() => import('@/components/content/ProductGuides').then(mod => mod.ProductComparisonTable));
const ExpertOpinion = dynamic(() => import('@/components/content/ProductGuides').then(mod => mod.ExpertOpinion));
const ProductFAQ = dynamic(() => import('@/components/content/ProductGuides').then(mod => mod.ProductFAQ));

// Genuinely browser-only widgets keep ssr:false:
// - BackupTimeCalculator: interactive-only calculator, no content/SEO value in
//   its initial HTML — deferring it entirely is intentional perf.
// - ShareButtons: renders navigator.share-dependent UI (supportsNativeShare),
//   so server HTML could mismatch the client and cause hydration errors.
const BackupTimeCalculator = dynamic(() => import('@/components/UX/BackupTimeCalculator'), {
    ssr: false
});
const VariantSelector = dynamic(() => import('@/components/products/VariantSelector'));
// 360° spin viewer — client-only, drag/touch driven, mounts only when the
// server confirmed on-disk spin frames (spin360FrameCount >= 24) AND the user
// switches to the "360°" gallery tab. Keeps zero weight on 99% of pages today.
const ProductSpin360 = dynamic(() => import('@/components/products/ProductSpin360'), { ssr: false });
const RelatedLinks = dynamic(() => import('@/components/content/RelatedLinks'));
const ShareButtons = dynamic(() => import('@/components/products/ShareButtons'), { ssr: false });
import { SvgIcon } from '@/components/ui/SvgIcon';
import { sanitizeHtml, localizeInternalLinks } from '@/lib/htmlSanitize';
import { getCairoVoltWarrantyPolicy } from '@/lib/warranty-policy';
import { getBrandRelationshipLabel, isOfficialDistributorBrand } from '@/lib/distributor-status';
import { FREE_SHIPPING_THRESHOLD } from '@/lib/shipping';
import { STANDARD_RETURN_WINDOW_DAYS } from '@/lib/merchant-product-data';
import { getDiscountInfo } from '@/lib/pricing-display';
import { categoryKeyMap } from '@/lib/category-keys';
import { arSpecLabel } from '@/lib/spec-labels-ar';


interface Product {
    id: string; // Add id
    slug: string;
    sku?: string;
    mpn?: string;
    gtin?: string;
    gtin13?: string;
    brand: string;
    categorySlug: string;
    price: number;
    originalPrice?: number;
    stock?: number;
    featured?: boolean;
    images?: Array<{ url: string; alt?: string; isPrimary?: boolean }>;
    translations?: {
        en?: { name?: string; description?: string; shortDescription?: string; features?: string[]; metaTitle?: string; metaDesc?: string; faqs?: Array<{ question: string; answer: string }>; };
        ar?: { name?: string; description?: string; shortDescription?: string; features?: string[]; metaTitle?: string; metaDesc?: string; faqs?: Array<{ question: string; answer: string }>; };
    };
    expertOpinion?: {
        en?: string;
        ar?: string;
    };
    meta?: { keywords?: string; mainTerm?: string };
    variants?: ProductVariant[];
    colorVariants?: ProductColorVariant[];
}

interface ProductPageClientProps {
    product: Product;
    relatedProducts?: Product[];
    alsoBoughtProducts?: Product[];
    bundleData?: {
        bundleProducts: Array<{
            product: Product;
            slot: 'essential' | 'accessory';
            reason: { ar: string; en: string };
        }>;
        bundleDiscount: number;
        fullBundlePrice: number;
        dailyCost: number;
        totalSavings: number;
    };
    locale: string;
    brand: string;
    category: string;
    /** Whether /{brand}/{categorySlug} is a real routed page — when false the
     *  breadcrumb stops at the brand hub instead of linking a 404. */
    categoryRouteExists?: boolean;
    deliveryIntelligence: RegionalStats;
    userGovernorate: string;
    initialReviews: Review[];
    initialAggregateRating: AggregateRating | null;
    productDetail: {
        aiTldr?: { en: string[]; ar: string[] };
        localContext?: { en: string; ar: string };
        specifications?: Record<string, { en: string; ar: string }>;
        benchTest?: BenchTest;
    } | null;
    /** Number of 360° spin frames the build detected on disk under
     *  public/products/<brand>/<slug>/spin/. When < 24 the viewer never
     *  renders and the gallery-mode toggle is not shown (silent dark ship). */
    spin360FrameCount?: number;
    /** Live blog guides whose body links to this product, already localized
     *  (built server-side by getGuidesForProduct). Empty → no block. */
    guides?: Array<{ href: string; title: string }>;
    /** Last real change to this product's data (content-hash change log),
     *  pre-formatted on the server so hydration cannot disagree. */
    lastUpdated?: { iso: string; label: string };
    /** Curated live-price comparison against an adjacent sibling tier. */
    siblingComparison?: SiblingComparisonData | null;
}

// Category slug → Categories message key lives in '@/lib/category-keys', shared
// with the server page so the BreadcrumbList JSON-LD names the same shelf.

/** True when the text contains at least one Arabic letter. */
const hasArabicLetters = (text: string): boolean => /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/u.test(text);

const subscribeUrlSearch = (onStoreChange: () => void) => {
    window.addEventListener('popstate', onStoreChange);
    return () => window.removeEventListener('popstate', onStoreChange);
};

export default function ProductPageClient({ product, relatedProducts = [], alsoBoughtProducts = [], guides = [], bundleData, locale, brand, category, categoryRouteExists = true, deliveryIntelligence, userGovernorate, initialReviews, initialAggregateRating, productDetail, spin360FrameCount = 0, lastUpdated, siblingComparison }: ProductPageClientProps) {
    const isRTL = locale === 'ar';
    const tCommon = useTranslations('Common');

    // Get translations for the current product
    const tProduct = useTranslations('Product');
    const tCat = useTranslations('Categories');
    const tBrand = useTranslations('Brands');

    const tFAQ = useTranslations('FAQ');
    const { addToCart } = useCart();

    const [quantity, setQuantity] = useState(1);
    const [selectedImage, setSelectedImage] = useState(0);
    const [showAddedFeedback, setShowAddedFeedback] = useState(false);
    // Gallery mode toggle — 'photos' shows the existing static-image hero,
    // 'spin' mounts <ProductSpin360>. Toggle only rendered when the build
    // detected >= 24 real spin frames on disk. Silent dark ship otherwise.
    const [galleryMode, setGalleryMode] = useState<'photos' | 'spin'>('photos');
    const has360 = spin360FrameCount >= 24;

    // ═══ Variant State ═══
    const defaultVariant = useMemo(() => {
        const variants = product.variants || [];
        const productGtin = product.gtin13 || product.gtin;

        // Keep the initial on-page offer aligned with metadata, Merchant feeds
        // and structured data, even if a stale variant flag is introduced.
        return variants.find((variant) =>
            (product.mpn && variant.mpn === product.mpn)
            || (productGtin && variant.gtin === productGtin)
        )
            || variants.find((variant) => variant.price === product.price)
            || variants.find((variant) => variant.isDefault)
            || variants[0];
    }, [product.variants, product.mpn, product.gtin, product.gtin13, product.price]);
    const [selectedVariant, setSelectedVariant] = useState<ProductVariant | undefined>(defaultVariant);
    // Real stocked color swatch state (drives swatch UI + SKU/label sent to cart)
    const defaultColor = useMemo(() => {
        const colors = product.colorVariants || [];
        return colors.find((c) => c.isDefault) || colors[0];
    }, [product.colorVariants]);
    const urlColorParam = useSyncExternalStore(
        subscribeUrlSearch,
        () => new URLSearchParams(window.location.search).get('color') || '',
        () => '',
    );
    const [userPickedColor, setUserPickedColor] = useState<ProductColorVariant | undefined>(undefined);
    const selectedColor = useMemo(() => {
        if (userPickedColor) return userPickedColor;
        if (urlColorParam && product.colorVariants?.length) {
            const match = product.colorVariants.find((c) => c.id === urlColorParam);
            if (match) return match;
        }
        return defaultColor;
    }, [userPickedColor, urlColorParam, product.colorVariants, defaultColor]);
    const warrantyPolicy = getCairoVoltWarrantyPolicy(product.slug, brand);
    const warrantyHref = isRTL ? warrantyPolicy.policyUrl : `/en${warrantyPolicy.policyUrl}`;
    const freeShippingFrom = FREE_SHIPPING_THRESHOLD.toLocaleString('en-US');

    // Active pricing — variant overrides product-level values; color overrides SKU
    const activePrice = selectedVariant?.price ?? product.price;
    const activeOriginalPrice = selectedVariant?.originalPrice ?? product.originalPrice;
    const activeSku = selectedColor?.sku ?? selectedVariant?.sku ?? product.sku;
    const activeStock = selectedVariant?.stock ?? (product.stock || 0);
    // Display-only pre-discount reference (never affects checkout/feed/schema)
    const discount = getDiscountInfo(activePrice, activeOriginalPrice);

    // Variant-aware product for BundleSelector — overrides price/name/sku with selected variant or color
    const variantAwareMainProduct = useMemo(() => {
        if (selectedVariant) {
            const variantName = selectedVariant.model;
            return {
                ...product,
                id: `static_${product.slug}_${selectedVariant.id}`,
                sku: selectedVariant.sku,
                price: selectedVariant.price,
                translations: {
                    ...product.translations,
                    en: {
                        ...product.translations?.en,
                        name: product.translations?.en?.name
                            ? `${product.translations.en.name} (${variantName})`
                            : variantName,
                    },
                    ar: {
                        ...product.translations?.ar,
                        name: product.translations?.ar?.name
                            ? localizeArabicBrandNames(`${product.translations.ar.name} (${variantName})`)
                            : localizeArabicBrandNames(variantName),
                    },
                },
            };
        }
        if (selectedColor) {
            return {
                ...product,
                id: `static_${product.slug}_${selectedColor.id}`,
                sku: selectedColor.sku,
                translations: {
                    ...product.translations,
                    en: {
                        ...product.translations?.en,
                        name: product.translations?.en?.name
                            ? `${product.translations.en.name} — ${selectedColor.label.en}`
                            : selectedColor.label.en,
                    },
                    ar: {
                        ...product.translations?.ar,
                        name: product.translations?.ar?.name
                            ? localizeArabicBrandNames(`${product.translations.ar.name} — ${selectedColor.label.ar}`)
                            : selectedColor.label.ar,
                    },
                },
            };
        }
        return product;
    }, [product, selectedVariant, selectedColor]);

    // Sticky Buy Bar Logic
    const [showStickyBar, setShowStickyBar] = useState(false);
    const addToCartButtonRef = useRef<HTMLButtonElement>(null);

    useEffect(() => {
        const observer = new IntersectionObserver(
            ([entry]) => {
                // Show sticky bar when main button is NOT visible (scrolled past)
                setShowStickyBar(!entry.isIntersecting);
            },
            { threshold: 0 }
        );

        if (addToCartButtonRef.current) {
            observer.observe(addToCartButtonRef.current);
        }

        return () => observer.disconnect();
    }, []);

    // Analytics: log product view
    useEffect(() => {
        trackViewItem({
            item_id: product.id,
            item_name: product.translations?.[locale as 'ar' | 'en']?.name || product.slug,
            item_brand: product.brand,
            item_category: product.categorySlug,
            price: activePrice,
            quantity: 1,
        });
        // TikTok Pixel: ViewContent
        ttqViewContent({
            content_id: product.id,
            content_name: product.translations?.[locale as 'ar' | 'en']?.name || product.slug,
            content_type: 'product',
            value: activePrice,
        });
        // OpenAI Ads pixel: contents_viewed (catalog SKU as the content id)
        oaiContentsViewed({
            id: product.sku || product.slug || product.id,
            name: product.translations?.[locale as 'ar' | 'en']?.name || product.slug,
            priceEgp: activePrice,
        });
    }, [product.id, product.sku, product.slug, product.brand, product.categorySlug, activePrice, product.translations, locale]);

    const getLocalizedHref = (path: string) => {
        const cleanPath = path.startsWith('/') ? path : `/${path}`;
        return locale === 'ar' ? cleanPath : `/${locale}${cleanPath}`;
    };

    const rawCurrentTranslation = product.translations?.[locale as 'ar' | 'en'] || product.translations?.en;
    const localizedTextTranslation = isRTL && rawCurrentTranslation
        ? localizeArabicBrandContent({ ...rawCurrentTranslation, description: '' })
        : rawCurrentTranslation;
    const currentTranslation = isRTL && rawCurrentTranslation
        ? {
            ...localizedTextTranslation,
            description: localizeArabicBrandHtml(rawCurrentTranslation.description || ''),
        }
        : rawCurrentTranslation;
    const productName = currentTranslation?.name || product.slug;
    const productDesc = currentTranslation?.description || '';
    // Parse battery capacity from product detail specs for the BackupTimeCalculator.
    // Handles formats like "24,000mAh (86.4Wh)", "10,000mAh", or "256Wh".
    const parsedCapacity = (() => {
        const capStr = productDetail?.specifications?.['Capacity']?.en ?? '';
        const mahMatch = capStr.replace(/,/g, '').match(/(\d+(?:\.\d+)?)\s*mAh/i);
        const whMatch = capStr.replace(/,/g, '').match(/(\d+(?:\.\d+)?)\s*Wh/i);
        const mah = mahMatch ? parseFloat(mahMatch[1]) : 0;
        const wh = whMatch ? parseFloat(whMatch[1]) : 0;
        return mah > 0 ? { mah, wh: wh || undefined } : null;
    })();

    const handleAddToCart = () => {
        if (isRecallPurchaseBlockedSlug(product.slug)) return;
        // flushSync forces React to paint the green feedback BEFORE startTransition batches the cart update
        flushSync(() => {
            setShowAddedFeedback(true);
        });
        setTimeout(() => setShowAddedFeedback(false), 1500);

        // Build the cart item name: include variant model or color if applicable
        const activeColorLabel = selectedColor
            ? (isRTL ? selectedColor.label.ar : selectedColor.label.en)
            : '';
        const cartItemName = selectedVariant
            ? `${productName} — ${selectedVariant.model} (${selectedVariant.capacity})`
            : activeColorLabel
                ? `${productName} — ${activeColorLabel}`
                : productName;

        // Analytics: log add to cart (use active variant pricing)
        trackAddToCart({
            item_id: product.id,
            item_name: cartItemName,
            item_brand: product.brand,
            item_category: product.categorySlug,
            price: activePrice,
            quantity: quantity,
        });

        // Cart update happens in background via useTransition in CartContext
        const cartProductId = selectedVariant
            ? `${product.id}_${selectedVariant.id}`
            : selectedColor
                ? `${product.id}_${selectedColor.id}`
                : product.id;
        addToCart({
            productId: cartProductId,
            sku: activeSku, // 🧬 بصمة القطعة (sku الـvariant/اللون إن وُجد وإلا sku المنتج)
            name: cartItemName,
            price: activePrice,
            quantity: quantity,
            image: (selectedColor?.imageIndex !== undefined && product.images?.[selectedColor.imageIndex]?.url)
                || product.images?.[0]?.url,
            brand: product.brand
        });
        // إشارة انخراط: تُلغي/تُخفي نداء واتساب المتأخّر (العميل أضاف للسلة فعلاً)
        try { window.dispatchEvent(new Event('cv:addtocart')); } catch { /* noop */ }
    };

    // (زر «اطلب عبر واتساب» الدائم أُزيل — استُبدل بنداء واتساب ذكي بعد 30ث: WhatsAppNudge)

    const images = product.images || [];
    const primaryImage = images[selectedImage]?.url || '';
    // LCP hero: serve the pre-generated static variants directly (FAH's
    // adapter can't drive Next 16's optimizer, so <Image> otherwise paints the
    // raw 1080px master AND a hardcoded /api/img preload fetches a 2nd, unused
    // AVIF copy).
    //
    // The `unoptimized` + srcSet half of that fix never actually worked:
    // next/image spreads its own computed attributes last, so the srcSet passed
    // here was overwritten with `undefined` and never reached the DOM. Measured
    // in the built markup — this was the ONE image on the product page with no
    // `srcset`, so every device downloaded the 800px file (79.6 KB on this SKU)
    // while the <link rel=preload> in page.tsx correctly asked for the 480px one
    // (30.5 KB) on phones: two files, one image. ProductImage now renders the
    // <img> itself when a candidate ladder exists, so the srcSet survives and
    // the preload resolves to the same file the <img> picks.
    // Every gallery image has -800 and -480 siblings, so swipes are safe.
    const heroImage800 = primaryImage.replace(/\.webp$/, '-800.webp');
    const heroImage480 = primaryImage.replace(/\.webp$/, '-480.webp');
    const heroSrcSet = `${heroImage480} 480w, ${heroImage800} 800w`;
    const translatedCategory = tCat(categoryKeyMap[category] || 'other');
    const normalizedRouteBrand = brand.toLowerCase();
    const normalizedProductBrand = product.brand.toLowerCase();
    const isSoundcoreBrand = normalizedRouteBrand === 'soundcore' || normalizedProductBrand === 'soundcore';
    const isJblBrand = !isSoundcoreBrand && (normalizedRouteBrand === 'jbl' || normalizedProductBrand === 'jbl');
    const isAnkerBrand = !isSoundcoreBrand && !isJblBrand && (normalizedRouteBrand === 'anker' || normalizedProductBrand === 'anker');
    const translatedBrandValue = isSoundcoreBrand
        ? tBrand('soundcore')
        : isJblBrand
            ? tBrand('jbl')
            : isAnkerBrand
                ? tBrand('anker')
                : tBrand('joyroom');
    const translatedBrand = isRTL
        ? localizeArabicBrandNames(translatedBrandValue)
        : translatedBrandValue;
    const fallbackGradientClass = isSoundcoreBrand
        ? 'from-orange-400 to-pink-600'
        : isJblBrand
            ? 'from-orange-500 to-amber-700'
            : isAnkerBrand
                ? 'from-blue-400 to-blue-600'
                : 'from-red-400 to-red-600';
    const selectedThumbnailClass = (isSoundcoreBrand || isJblBrand)
        ? 'border-orange-500 shadow-lg ring-2 ring-orange-500/20'
        : isAnkerBrand
            ? 'border-blue-600 shadow-lg ring-2 ring-blue-600/20'
            : 'border-red-600 shadow-lg ring-2 ring-red-600/20';
    const brandBadgeClass = (isSoundcoreBrand || isJblBrand)
        ? 'bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-300'
        : isAnkerBrand
            ? 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300'
            : 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300';
    const summaryClass = (isSoundcoreBrand || isJblBrand)
        ? 'border-orange-200 bg-orange-50/50 dark:border-orange-800 dark:bg-orange-950/30'
        : isAnkerBrand
            ? 'border-blue-200 bg-blue-50/50 dark:border-blue-800 dark:bg-blue-950/30'
            : 'border-red-200 bg-red-50/50 dark:border-red-800 dark:bg-red-950/30';
    const summaryDotClass = (isSoundcoreBrand || isJblBrand) ? 'bg-orange-600' : isAnkerBrand ? 'bg-blue-600' : 'bg-red-600';
    const purchaseButtonClass = (isSoundcoreBrand || isJblBrand)
        ? 'bg-orange-600 hover:bg-orange-700 text-white shadow-orange-600/30 hover:scale-[1.02]'
        : isAnkerBrand
            ? 'bg-blue-600 hover:bg-blue-700 text-white shadow-blue-600/30 hover:scale-[1.02]'
            : 'bg-red-600 hover:bg-red-700 text-white shadow-red-600/30 hover:scale-[1.02]';
    const stickyButtonClass = (isSoundcoreBrand || isJblBrand)
        ? 'bg-orange-600 hover:bg-orange-700 shadow-orange-600/30'
        : isAnkerBrand
            ? 'bg-blue-600 hover:bg-blue-700 shadow-blue-600/30'
            : 'bg-red-600 hover:bg-red-700 shadow-red-600/30';
    // Recall state is a safety fact, not an indexing one. These used to read
    // SEO_NOINDEX_PRODUCT_SLUGS, which meant making a recall notice findable
    // silently deleted its warning and put a recalled pack back on sale.
    const isRecalled = isRecallAffectedSlug(product.slug);
    const isOutOfStock = activeStock <= 0 || isRecallPurchaseBlockedSlug(product.slug);
    // The model is named in a recall, but the units we hold were serial-checked
    // against the manufacturer's tool and fall outside it. The notice stays —
    // a buyer who looks up the model will find the recall — but it states the
    // check and its date instead of telling them to stop using the product.
    const recallScopeCheck = RECALL_STOCK_VERIFIED_OUTSIDE_SCOPE[product.slug];
    const stockVerifiedOutsideRecall = Boolean(recallScopeCheck);

    // Breadcrumb Data - Strict Lowercase URLs
    const brandLower = product.brand.toLowerCase();
    const categoryLower = product.categorySlug.toLowerCase();

    // Display names (Capitalized)
    const brandDisplay = getBrandDisplayName(product.brand, locale);
    // categorySlug is reliable for linking, category param might be mixed case

    // Dynamic Headings for AI Summary
    const hash = typeof product.slug === 'string' ? product.slug.split('').reduce((acc, char) => acc + char.charCodeAt(0), 0) : 0;

    const arAiHeadings = ['ملخص سريع', 'الخلاصة المختصرة', 'عشان وقتك', 'في السريع كده', 'إجابتك المختصرة', 'ع الماشي'];
    const enAiHeadings = ['Quick Summary', 'TL;DR', 'Fast Facts', 'In a Nutshell', 'For Your Time', 'Bottom Line'];

    const selectedArAiHeading = arAiHeadings[hash % arAiHeadings.length];
    const selectedEnAiHeading = enAiHeadings[hash % enAiHeadings.length];

    return (
        <div className={`min-h-screen pb-20 overflow-x-hidden ${locale === 'ar' ? 'rtl' : 'ltr'}`}>

            {/* 🌐 «افتح في المتصفح» — يظهر فقط داخل المتصفحات المدمجة (يحل حجب دخول جوجل هناك) */}
            <OpenInBrowserBanner locale={locale} />
            {/* 💬 نداء واتساب ذكي: يظهر بعد 30ث لو ما أضافش للسلة — فوق شريط الطلب/الكوبون بلا تصادم */}
            <WhatsAppNudge isRTL={isRTL} productName={productName} />

            {/* Visual Interface Layer */}

            {/* Breadcrumb */}
            <div className="bg-gray-50 dark:bg-gray-900/50 border-b border-gray-200 dark:border-gray-800">
                <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3">
                    <nav className="text-sm text-gray-600 dark:text-gray-400" aria-label={isRTL ? 'مسار التصفح' : 'Breadcrumb'}>
                        <div className="flex flex-wrap items-center gap-y-1">
                            <Link href={`${locale === 'ar' ? '/' : '/en'}`} className="hover:text-blue-600 transition-colors flex-shrink-0">
                                {locale === 'ar' ? 'الرئيسية' : 'Home'}
                            </Link>
                            <span className="mx-2 text-gray-300 dark:text-gray-600 flex-shrink-0">/</span>
                            <Link href={getLocalizedHref(`/${brandLower}`)} className="hover:text-blue-600 transition-colors flex-shrink-0">
                                {brandDisplay}
                            </Link>
                            {/* Only link the category level when its route exists —
                                unrouted categories (e.g. anker/accessories) would 404. */}
                            {categoryRouteExists && (
                                <>
                                    <span className="mx-2 text-gray-300 dark:text-gray-600 flex-shrink-0">/</span>
                                    <Link href={getLocalizedHref(`/${brandLower}/${categoryLower}`)} className="hover:text-blue-600 transition-colors flex-shrink-0">
                                        {translatedCategory}
                                    </Link>
                                </>
                            )}
                        </div>
                        {/* Product name kept in the breadcrumb for crawlers + screen
                            readers, but visually hidden (sr-only) so it doesn't duplicate
                            the visible <h1> below the gallery. sr-only stays in the DOM /
                            accessibility tree (NOT display:none), so SEO is unaffected. */}
                        <p className="sr-only">
                            {productName}
                        </p>
                    </nav>
                </div>
            </div>

            {/* CategoryOverviewBlock removed — content duplicated by QuickSummary + ShortDescription above */}

            {/* Product Section */}
            <div className="container mx-auto px-3 sm:px-4 py-4 md:py-8 max-w-full">
                <article className="grid lg:grid-cols-2 gap-4 sm:gap-6 lg:gap-12 max-w-full min-w-0">
                    {/* Product Images */}
                    <div className="space-y-4 max-w-full min-w-0">
                        {/* Gallery mode toggle — only when real spin frames exist on disk.
                            Ships dark by default: every current product has 0 frames and
                            renders exactly as before. */}
                        {has360 && (
                            <div
                                role="tablist"
                                aria-label={isRTL ? 'وضع عرض المنتج' : 'Product gallery mode'}
                                className="inline-flex items-center gap-1 p-1 bg-gray-100 dark:bg-gray-800 rounded-full text-sm font-medium"
                            >
                                <button
                                    type="button"
                                    role="tab"
                                    aria-selected={galleryMode === 'photos'}
                                    onClick={() => setGalleryMode('photos')}
                                    className={`px-4 py-1.5 rounded-full transition-colors ${
                                        galleryMode === 'photos'
                                            ? `${(isSoundcoreBrand || isJblBrand) ? 'bg-orange-600' : isAnkerBrand ? 'bg-blue-600' : 'bg-red-600'} text-white shadow`
                                            : 'text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white'
                                    }`}
                                >
                                    {isRTL ? 'الصور' : 'Photos'}
                                </button>
                                <button
                                    type="button"
                                    role="tab"
                                    aria-selected={galleryMode === 'spin'}
                                    onClick={() => setGalleryMode('spin')}
                                    className={`px-4 py-1.5 rounded-full transition-colors ${
                                        galleryMode === 'spin'
                                            ? `${(isSoundcoreBrand || isJblBrand) ? 'bg-orange-600' : isAnkerBrand ? 'bg-blue-600' : 'bg-red-600'} text-white shadow`
                                            : 'text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white'
                                    }`}
                                >
                                    <span aria-hidden="true" className="mr-1">360°</span>
                                    {isRTL ? 'عرض 360°' : '360° View'}
                                </button>
                            </div>
                        )}
                        {/* Main Image */}
                        {has360 && galleryMode === 'spin' ? (
                            <ProductSpin360
                                slug={product.slug}
                                brand={product.brand}
                                frameCount={spin360FrameCount}
                                locale={locale === 'ar' ? 'ar' : 'en'}
                                primaryImage={heroImage800}
                                altName={productName}
                            />
                        ) : (
                        <div
                            className="relative aspect-square mx-auto w-full bg-white dark:bg-gray-900 rounded-2xl overflow-hidden border border-gray-200 dark:border-gray-700 shadow-lg isolate"
                            onTouchStart={(e) => {
                                const touch = e.touches[0];
                                (e.currentTarget as HTMLDivElement).dataset.touchStartX = touch.clientX.toString();
                            }}
                            onTouchEnd={(e) => {
                                const touchStartX = parseFloat((e.currentTarget as HTMLDivElement).dataset.touchStartX || '0');
                                const touchEndX = e.changedTouches[0].clientX;
                                const diff = touchStartX - touchEndX;
                                if (Math.abs(diff) > 50) {
                                    if (diff > 0 && selectedImage < images.length - 1) {
                                        setSelectedImage(selectedImage + 1);
                                    } else if (diff < 0 && selectedImage > 0) {
                                        setSelectedImage(selectedImage - 1);
                                    }
                                }
                            }}
                        >
                            {product.featured && (
                                <span className={`absolute top-4 ${isRTL ? 'left-4' : 'right-4'} px-3 py-1.5 bg-yellow-400 text-black text-sm font-bold rounded-full z-10 flex items-center gap-1`}>
                                    <SvgIcon name="star" className="w-4 h-4" /> {isRTL ? 'مميز' : 'Featured'}
                                </span>
                            )}

                            {/* Navigation Arrows */}
                            {images.length > 1 && (
                                <>
                                    <button
                                        onClick={() => setSelectedImage(selectedImage > 0 ? selectedImage - 1 : images.length - 1)}
                                        className={`absolute ${isRTL ? 'right-2' : 'left-2'} top-1/2 -translate-y-1/2 z-20 w-10 h-10 bg-white/90 dark:bg-gray-800/90 rounded-full shadow-lg flex items-center justify-center hover:bg-white dark:hover:bg-gray-700 transition-all hover:scale-110`}
                                        aria-label={isRTL ? 'الصورة السابقة' : 'Previous image'}
                                    >
                                        <svg className={`w-5 h-5 text-gray-700 dark:text-white ${isRTL ? '' : 'rotate-180'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                                        </svg>
                                    </button>
                                    <button
                                        onClick={() => setSelectedImage(selectedImage < images.length - 1 ? selectedImage + 1 : 0)}
                                        className={`absolute ${isRTL ? 'left-2' : 'right-2'} top-1/2 -translate-y-1/2 z-20 w-10 h-10 bg-white/90 dark:bg-gray-800/90 rounded-full shadow-lg flex items-center justify-center hover:bg-white dark:hover:bg-gray-700 transition-all hover:scale-110`}
                                        aria-label={isRTL ? 'الصورة التالية' : 'Next image'}
                                    >
                                        <svg className={`w-5 h-5 text-gray-700 dark:text-white ${isRTL ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                                        </svg>
                                    </button>
                                </>
                            )}

                            {/* Image Counter */}
                            {images.length > 1 && (
                                <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-20 px-3 py-1 bg-black/60 text-white text-sm rounded-full" style={{ direction: 'ltr', unicodeBidi: 'bidi-override' }}>
                                    {`${selectedImage + 1} / ${images.length}`}
                                </div>
                            )}

                            {/* Product Image — full-bleed inside card; overflow-hidden clips to rounded border */}
                            <div className="absolute inset-0 overflow-hidden">
                                {primaryImage ? (
                                    <ProductImage
                                        src={heroImage800}
                                        srcSet={heroSrcSet}
                                        alt={productName}
                                        slug={product.slug}
                                        brand={product.brand}
                                        category={product.categorySlug || category}
                                        fill
                                        priority
                                        unoptimized
                                        sizes="(max-width: 640px) 480px, 800px"
                                        imageClassName="object-cover"
                                        isPrimary
                                        locale={locale}
                                    />
                                ) : (
                                    <div className={`absolute inset-0 flex items-center justify-center text-8xl font-bold bg-gradient-to-br ${fallbackGradientClass} bg-clip-text text-transparent`}>
                                        {brand.charAt(0).toUpperCase()}
                                    </div>
                                )}
                            </div>
                        </div>
                        )}

                        {/* Thumbnail Images */}
                        {images.length > 1 && (
                            <div
                                className="flex flex-nowrap gap-2 sm:gap-3 overflow-x-auto pb-2 scrollbar-hide snap-x snap-mandatory -mx-1 px-1"
                                style={{ WebkitOverflowScrolling: 'touch', touchAction: 'pan-x' }}
                            >
                                {images.map((img, idx) => {
                                    // Use pre-generated 128px thumbnail for gallery strips
                                    // (Firebase App Hosting lacks /_next/image optimizer)
                                    const thumbUrl = img.url.replace(/\.webp$/, '-thumb.webp');
                                    // Catalogue alts are single-language. When this one is in the
                                    // other language (Arabic letters on an English page, none on an
                                    // Arabic page), use a localized "<name> — view N" label instead.
                                    // An Arabic alt on an Arabic page gets the site's Arabic brand
                                    // spellings (as og:image:alt does); Latin alts are never run
                                    // through the localiser, which produced "انكر 737 premium …".
                                    const rawAlt = img.alt?.trim() || '';
                                    const thumbAlt = !rawAlt
                                        ? productName
                                        : isRTL
                                            ? (hasArabicLetters(rawAlt)
                                                ? localizeArabicBrandNames(rawAlt)
                                                : `${productName} — صورة ${idx + 1}`)
                                            : (!hasArabicLetters(rawAlt)
                                                ? rawAlt
                                                : `${productName} — view ${idx + 1}`);
                                    return (
                                    <button
                                        key={idx}
                                        aria-label={`View image ${idx + 1}`}
                                        title={`View image ${idx + 1}`}
                                        onClick={() => { setSelectedImage(idx); }}
                                        className={`relative flex-none w-16 sm:w-20 aspect-square rounded-xl border-2 overflow-hidden transition-all snap-start bg-white ${selectedImage === idx
                                            ? selectedThumbnailClass
                                            : 'border-gray-200 hover:border-gray-300'
                                            }`}
                                    >
                                        <ProductImage
                                            src={thumbUrl}
                                            alt={thumbAlt}
                                            slug={product.slug}
                                            brand={product.brand}
                                            category={product.categorySlug || category}
                                            fill
                                            loading="lazy"
                                            sizes="80px"
                                            imageClassName="object-cover"
                                            locale={locale}
                                            lightweight
                                        />
                                    </button>
                                    );
                                })}
                            </div>
                        )}
                    </div>

                    {/* Product Info */}
                    <div className="space-y-6 max-w-full min-w-0">

                        {/* QuickSummary removed — duplicated H1 + Brand Badge + Price Block */}

                        {/* Brand & Stock */}
                        <div className="flex flex-wrap items-center gap-2">
                            <span className={`px-4 py-1.5 text-sm font-bold rounded-full ${brandBadgeClass}`}>
                                {translatedBrand}
                            </span>
                            {/* Availability Badge - Dynamic Brand (variant-aware: follows the selected variant's stock) */}
                            {!isOutOfStock ? (
                                <span className={`px-4 py-1.5 text-sm font-medium rounded-full flex items-center gap-2 ${brandBadgeClass}`}>
                                    <span className="w-2 h-2 rounded-full bg-current animate-pulse" />
                                    {brandDisplay} — {tProduct('inStock')}
                                </span>
                            ) : (
                                <span className="px-4 py-1.5 text-sm font-medium bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400 rounded-full">
                                    {tProduct('outOfStock')}
                                </span>
                            )}
                        </div>

                        {/* Title */}
                        <h1 className="text-2xl md:text-3xl lg:text-4xl font-bold text-gray-900 dark:text-white leading-tight">
                            {productName}
                        </h1>

                        {isRecalled && (
                            <div
                                role="note"
                                className={stockVerifiedOutsideRecall
                                    ? 'rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm leading-7 text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100'
                                    : 'rounded-xl border border-red-300 bg-red-50 p-4 text-sm leading-7 text-red-900 dark:border-red-800 dark:bg-red-950/40 dark:text-red-100'}
                            >
                                <p className="font-bold">
                                    {stockVerifiedOutsideRecall
                                        ? (isRTL ? 'ℹ️ هذا الموديل مذكور في استدعاء — ووحداتنا مفحوصة خارج نطاقه' : 'ℹ️ This model appears in a recall — our units were checked and fall outside it')
                                        : (isRTL ? '⚠️ استدعاء سلامة — أوقف الاستخدام واسترد قيمته' : '⚠️ Safety recall — stop using it and claim your refund')}
                                </p>
                                <p className="mt-2">
                                    {stockVerifiedOutsideRecall
                                        ? (isRTL
                                            ? `الشركة المصنّعة أدرجت هذا الموديل في برنامج استدعاء يخص أرقام تسلسلية محددة. فحصت كايرو فولت سيريالات الوحدات المتوفرة لديها مقابل ${recallScopeCheck?.source} بتاريخ ${recallScopeCheck?.checkedOn}، ووقعت خارج النطاق المتأثر. ننصحك بالتحقق من سيريال وحدتك بنفسك عند الاستلام عبر الرابط الرسمي أدناه.`
                                            : `The manufacturer listed this model in a recall programme covering specific serial numbers. CairoVolt checked the serials of the units it stocks against ${recallScopeCheck?.source} on ${recallScopeCheck?.checkedOn} and they fall outside the affected range. We still recommend verifying your own unit's serial on arrival using the official link below.`)
                                        : (isRTL
                                            ? 'هذا الموديل مدرج في برنامج استدعاء الشركة المصنّعة بسبب خطر ارتفاع حرارة خلايا الليثيوم. لو عندك وحدة: أوقف استخدامها، تحقق من السيريال على الصفحة الرسمية، واتبع خطوات الاسترداد — الشركة تعوّض القيمة. لا نبيع وحدات جديدة منه، وفريق دعم كايرو فولت يساعدك في الإجراءات.'
                                            : 'This model is in the manufacturer recall programme over a lithium-cell overheating hazard. If you own one: stop using it, check the serial on the official page, and follow the refund steps — the manufacturer compensates you. We do not sell new units, and CairoVolt support will help you through the process.')}
                                </p>
                                <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
                                    <a
                                        href="https://www.anker.com/rc2506"
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex font-semibold underline"
                                    >
                                        {isRTL ? 'تحقّق من سيريال وحدتك (Anker)' : 'Check your unit’s serial (Anker)'}
                                    </a>
                                    {/* Only when the product cannot be bought here. Steering a visitor
                                        away from stock they can actually order would be self-defeating. */}
                                    {!stockVerifiedOutsideRecall && (
                                    <Link
                                        href={`${isRTL ? '' : '/en'}/anker/power-banks`}
                                        className="inline-flex font-semibold underline"
                                    >
                                        {isRTL ? 'بدائل باور بانك متاحة للشراء' : 'Power banks available to buy'}
                                    </Link>
                                    )}
                                </div>
                            </div>
                        )}

                        {/* Verified rating summary — same purchase-verified data as the reviews section; hidden when there are no reviews */}
                        {initialAggregateRating && initialAggregateRating.reviewCount > 0 && (
                            <a
                                href="#reviews"
                                className="inline-flex items-center gap-2 w-fit text-sm text-gray-700 dark:text-gray-300 hover:underline"
                                aria-label={isRTL
                                    ? `التقييم ${initialAggregateRating.ratingValue} من 5 — ${initialAggregateRating.reviewCount} تقييم من عملاء موثقين، انتقل إلى قسم التقييمات`
                                    : `Rated ${initialAggregateRating.ratingValue} out of 5 from ${initialAggregateRating.reviewCount} verified customer ${initialAggregateRating.reviewCount === 1 ? 'review' : 'reviews'}, jump to the reviews section`}
                            >
                                <span className="flex gap-0.5" aria-hidden="true">
                                    {[1, 2, 3, 4, 5].map(star => (
                                        <span
                                            key={star}
                                            className={`text-base leading-none ${star <= parseFloat(initialAggregateRating.ratingValue) ? 'text-amber-400' : 'text-gray-300 dark:text-gray-600'}`}
                                        >
                                            ★
                                        </span>
                                    ))}
                                </span>
                                <span className="font-bold text-gray-900 dark:text-white" aria-hidden="true">
                                    {initialAggregateRating.ratingValue}
                                </span>
                                <span className="text-gray-500 dark:text-gray-400" aria-hidden="true">
                                    {isRTL
                                        ? `(${initialAggregateRating.reviewCount} تقييم)`
                                        : `(${initialAggregateRating.reviewCount} ${initialAggregateRating.reviewCount === 1 ? 'review' : 'reviews'})`}
                                </span>
                            </a>
                        )}

                        {!initialAggregateRating && initialReviews.length > 0 && (
                            <a
                                href="#reviews"
                                className="inline-flex items-center gap-2 w-fit text-sm text-gray-700 dark:text-gray-300 hover:underline"
                                aria-label={isRTL
                                    ? `عرض ${initialReviews.length} تقييم فردي موثق للمنتج`
                                    : `View ${initialReviews.length} verified individual product ${initialReviews.length === 1 ? 'review' : 'reviews'}`}
                            >
                                <SvgIcon name="check-circle" className="w-4 h-4 text-green-600" />
                                <span>
                                    {isRTL
                                        ? `${initialReviews.length} ${initialReviews.length === 1 ? 'تقييم فردي موثق' : 'تقييمات فردية موثقة'}`
                                        : `${initialReviews.length} verified individual ${initialReviews.length === 1 ? 'review' : 'reviews'}`}
                                </span>
                            </a>
                        )}

                        {/* Short Description removed — already displayed inside QuickSummary above */}

                        {/* Answer-first lead + AI TL;DR.
                            The first aiTldr point (authored as a ≤50-word, price-free
                            answer: what it is, the key spec, who it fits) renders as an
                            always-visible sentence right under the title, so a shopper and
                            an answer engine both get the short answer without opening
                            anything. It is part of this server-rendered client component's
                            initial HTML (not a client-only dynamic import). The remaining
                            points stay collapsed to save above-the-fold scroll, in the DOM
                            inside <details>. Both carry data-speakable="ai-tldr", so the
                            page's Speakable selector covers the same text as before. */}
                        {productDetail?.aiTldr && (() => {
                            const tldrPoints = (isRTL ? productDetail.aiTldr.ar : productDetail.aiTldr.en) || [];
                            const [leadPoint, ...morePoints] = tldrPoints;
                            const showPoint = (point: string) => (isRTL ? localizeArabicBrandNames(point) : point);
                            return (
                                <>
                                    {leadPoint && (
                                        <p
                                            className="text-sm md:text-base leading-relaxed text-gray-700 dark:text-gray-300"
                                            data-speakable="ai-tldr"
                                        >
                                            {showPoint(leadPoint)}
                                        </p>
                                    )}
                                    {morePoints.length > 0 && (
                                        <CollapsibleSection
                                            className={`p-4 rounded-xl border-2 ${summaryClass}`}
                                            summaryClassName="text-sm font-bold text-gray-800 dark:text-gray-200"
                                            summary={
                                                <span className="flex items-center gap-1.5">
                                                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M13 10V3L4 14h7v7l9-11h-7z" /></svg>
                                                    {isRTL ? selectedArAiHeading : selectedEnAiHeading}
                                                </span>
                                            }
                                        >
                                            <ul className="space-y-1" data-speakable="ai-tldr">
                                                {morePoints.map((point: string, idx: number) => (
                                                    <li key={idx} className="flex items-start gap-2 text-sm text-gray-700 dark:text-gray-300">
                                                        <span className={`mt-1 w-1.5 h-1.5 rounded-full flex-shrink-0 ${summaryDotClass}`} />
                                                        {showPoint(point)}
                                                    </li>
                                                ))}
                                            </ul>
                                        </CollapsibleSection>
                                    )}
                                </>
                            );
                        })()}

                        {/* Local Pain Point — inline if short, collapsible if long (>250 chars)
                            so a deep report block stays crawlable in the DOM but does not dominate scroll. */}
                        {productDetail?.localContext && (() => {
                            const localText = isRTL
                                ? localizeArabicBrandNames(productDetail.localContext.ar)
                                : productDetail.localContext.en;
                            const isDeep = localText.length > 250;
                            const box = (
                                <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800">
                                    <p className="text-sm text-amber-900 dark:text-amber-200 leading-relaxed">{localText}</p>
                                </div>
                            );
                            if (!isDeep) {
                                return (
                                    <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800">
                                        <p className="text-sm text-amber-900 dark:text-amber-200 flex items-start gap-2">
                                            <svg className="w-4 h-4 mt-0.5 flex-shrink-0 text-amber-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" /><path strokeLinecap="round" strokeLinejoin="round" d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" /></svg>
                                            {localText}
                                        </p>
                                    </div>
                                );
                            }
                            return (
                                <CollapsibleSection
                                    className="rounded-lg bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800 p-3"
                                    summaryClassName="text-sm font-semibold text-amber-900 dark:text-amber-200"
                                    summary={
                                        <span className="flex items-center gap-2">
                                            <span aria-hidden>🇪🇬</span>
                                            {isRTL ? 'اعرف الاستخدام في مصر بعمق (طيران · حرارة · كهربا)' : 'How this fits Egyptian use — deep dive (airlines · heat · electricity)'}
                                        </span>
                                    }
                                >
                                    {box}
                                </CollapsibleSection>
                            );
                        })()}

                        {/* ═══ Product Color Swatch Selector ═══ */}
                        {product.colorVariants && product.colorVariants.length > 1 && (
                            <ColorVariantSelector
                                colors={product.colorVariants}
                                selectedColorId={selectedColor?.id || product.colorVariants[0].id}
                                onSelect={(color) => {
                                    setUserPickedColor(color);
                                    if (color.imageIndex !== undefined && product.images?.[color.imageIndex]) {
                                        setSelectedImage(color.imageIndex);
                                        setGalleryMode('photos');
                                    }
                                }}
                                locale={locale}
                            />
                        )}

                        {/* ═══ Product Variant Selector ═══ */}
                        {product.variants && product.variants.length > 1 && (
                            <VariantSelector
                                variants={product.variants}
                                selectedVariantId={selectedVariant?.id || product.variants[0].id}
                                onSelect={setSelectedVariant}
                                locale={locale}
                                brandColor={isAnkerBrand || isSoundcoreBrand ? 'blue' : 'red'}
                            />
                        )}

                        {/* Price */}
                        <div className="py-3 md:py-4 border-y border-gray-100 dark:border-gray-800">
                            <div className="flex flex-wrap items-end gap-2 md:gap-3">
                                <span className="text-3xl md:text-4xl lg:text-5xl font-bold text-gray-900 dark:text-white transition-all duration-300">
                                    {activePrice.toLocaleString('en-US')}
                                </span>
                                <span className="text-base md:text-xl text-gray-600 dark:text-gray-300 mb-0.5 md:mb-1">
                                    {tCommon('egp')}
                                </span>
                                {discount.hasDiscount && (
                                    <span className="mb-1 inline-flex items-center rounded-full bg-red-600 px-2.5 py-1 text-sm font-extrabold text-white shadow-sm">
                                        {isRTL ? `خصم ${discount.percent}%` : `${discount.percent}% OFF`}
                                    </span>
                                )}
                            </div>
                            {discount.hasDiscount && activeOriginalPrice != null && (
                                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm md:text-base">
                                    <span className="text-gray-400 dark:text-gray-500 line-through">
                                        {activeOriginalPrice.toLocaleString('en-US')} {tCommon('egp')}
                                    </span>
                                    <span className="font-bold text-green-700 dark:text-green-400">
                                        {isRTL
                                            ? `وفّر ${discount.save.toLocaleString('en-US')} ${tCommon('egp')}`
                                            : `Save ${discount.save.toLocaleString('en-US')} ${tCommon('egp')}`}
                                    </span>
                                </div>
                            )}
                        </div>

                        {/* Trust row — COD, delivery estimate and shipping policy (published policy, estimate-only wording) */}
                        <div className="space-y-1.5 text-sm text-gray-700 dark:text-gray-300 -mt-2">
                            {/* Seller status + warranty card (src/lib/distributor-status.ts):
                                Anker, Soundcore and Joyroom only — JBL is sold as an
                                independent retailer and gets no distributor line. */}
                            {isOfficialDistributorBrand(brand) && (
                                <p className="flex items-center gap-1.5 font-semibold text-blue-800 dark:text-blue-300">
                                    <span aria-hidden="true">🛡️</span>
                                    <Link href={isRTL ? '/about' : '/en/about'} className="hover:underline">
                                        {getBrandRelationshipLabel(brand, isRTL ? 'ar' : 'en')}
                                        {warrantyPolicy.months
                                            ? (isRTL
                                                ? ` — ضمان كايرو فولت ${warrantyPolicy.months} شهرًا بكرت ضمان مطبوع`
                                                : ` — ${warrantyPolicy.months}-month CairoVolt warranty with a printed warranty card`)
                                            : ''}
                                    </Link>
                                </p>
                            )}
                            {deliveryIntelligence.cash_on_delivery && (
                                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-green-50 dark:bg-green-950/30 border border-green-200 dark:border-green-900/50 font-bold text-green-700 dark:text-green-400">
                                    <span aria-hidden="true">💵</span>
                                    {isRTL
                                        ? 'الدفع عند الاستلام متاح للطلبات المؤهلة'
                                        : 'Cash on delivery is available for eligible orders'}
                                </span>
                            )}
                            <p className="flex items-center gap-1.5">
                                <span aria-hidden="true">🗓️</span>
                                {isRTL
                                    ? `التوصيل إلى ${userGovernorate}: ${deliveryIntelligence.delivery_estimate}`
                                    : `Delivery to ${userGovernorate}: ${deliveryIntelligence.delivery_estimate}`}
                            </p>
                            <p className="flex items-center gap-1.5">
                                <span aria-hidden="true">🚚</span>
                                <a href="#shipping-information" className="hover:underline">
                                    {isRTL
                                        ? `الشحن مجاني للطلبات من ${freeShippingFrom} جنيه فأكثر — رسوم الشحن تبدأ من 70 جنيهاً وفق سياسة الشحن`
                                        : `Free shipping on orders of ${freeShippingFrom} EGP or more — shipping fees start from 70 EGP under the shipping policy`}
                                </a>
                            </p>
                            {/* The return window as a NUMBER, next to the price.
                             *
                             * The page already linked "return policy" from the
                             * footer and the shipping block, but a buyer deciding
                             * at the price does not open a policy page to find
                             * out whether a return exists — and every marketplace
                             * they are comparing us against states its window in
                             * the listing. A link is not an answer. */}
                            <p className="flex items-center gap-1.5">
                                <span aria-hidden="true">↩️</span>
                                <Link href={isRTL ? '/return-policy' : '/en/return-policy'} className="hover:underline">
                                    {isRTL
                                        ? `إرجاع أو استبدال خلال ${STANDARD_RETURN_WINDOW_DAYS} يومًا من الاستلام وفق سياسة الإرجاع`
                                        : `Return or exchange within ${STANDARD_RETURN_WINDOW_DAYS} days of delivery under the return policy`}
                                </Link>
                            </p>
                        </div>

                        {/* Purchase CTAs — Hidden when Out of Stock */}
                        {!isOutOfStock ? (
                            <>
                                {/* Quantity + Add to Cart — one row; Add-to-Cart takes the most space (WhatsApp moved to a smart 30s nudge) */}
                                <div className="flex flex-row items-stretch gap-2 sm:gap-3">
                                    <div className="flex flex-shrink-0 items-center border border-gray-200 dark:border-gray-700 rounded-xl overflow-hidden bg-white dark:bg-gray-800">
                                        <button
                                            onClick={() => { const nq = Math.max(1, quantity - 1); setQuantity(nq); }}
                                            className="min-w-[44px] px-2.5 sm:px-5 py-3 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors font-bold text-lg"
                                            aria-label={isRTL ? 'تقليل الكمية' : 'Decrease quantity'}
                                        >
                                            −
                                        </button>
                                        <span className="px-2 sm:px-5 py-3 font-bold text-lg min-w-[1.75rem] sm:min-w-[3rem] text-center">{quantity}</span>
                                        <button
                                            onClick={() => { const nq = quantity + 1; setQuantity(nq); }}
                                            className="min-w-[44px] px-2.5 sm:px-5 py-3 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors font-bold text-lg"
                                            aria-label={isRTL ? 'زيادة الكمية' : 'Increase quantity'}
                                        >
                                            +
                                        </button>
                                    </div>
                                    <button
                                        ref={addToCartButtonRef}
                                        onClick={handleAddToCart}
                                        data-add-to-cart
                                        className={`flex-1 min-w-0 px-3 sm:px-6 py-3 font-bold text-sm sm:text-lg rounded-xl transition-all duration-200 transform shadow-lg ${showAddedFeedback
                                            ? 'bg-green-600 scale-95 text-white shadow-green-600/30'
                                            : purchaseButtonClass
                                            }`}
                                    >
                                        {showAddedFeedback
                                            ? <><SvgIcon name="cart" className="w-5 h-5 inline-block" /> ✓ {isRTL ? 'تم الإضافة' : 'Added!'}</>
                                            : <><SvgIcon name="cart" className="w-5 h-5 inline-block" /> {tProduct('addToCart')}</>}
                                    </button>
                                </div>


                                {/* Bundle Selector Component */}
                                <div className="mt-8">
                                    <BundleSelector
                                        key={selectedVariant?.id || selectedColor?.id || 'default'}
                                        mainProduct={variantAwareMainProduct}
                                        relatedProducts={relatedProducts}
                                        bundleData={bundleData}
                                        locale={locale}
                                    />
                                </div>
                            </>
                        ) : (
                            /* Out of Stock / Recall — no purchase CTA */
                            <div className="space-y-4">
                                <div className="p-4 md:p-6 bg-gray-50 dark:bg-gray-800/50 rounded-xl border border-gray-200 dark:border-gray-700 text-center">
                                    <svg className="w-10 h-10 mx-auto mb-3 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                                        <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m9-.75a9 9 0 11-18 0 9 9 0 0118 0zm-9 3.75h.008v.008H12v-.008z" />
                                    </svg>
                                    <p className="text-lg font-bold text-gray-700 dark:text-gray-300 mb-1">
                                        {isRecalled
                                            ? (isRTL ? 'غير متاح للبيع — منتج مُستدعى' : 'Not for sale — recalled product')
                                            : (isRTL ? 'هذا المنتج غير متوفر حالياً' : 'This product is currently out of stock')}
                                    </p>
                                    <p className="text-sm text-gray-600 dark:text-gray-400 mb-4">
                                        {isRecalled
                                            ? (isRTL
                                                ? 'تواصل معنا عبر واتساب إذا كنت تملك وحدة وتحتاج مساعدة بخصوص الاستدعاء'
                                                : 'Contact us on WhatsApp if you already own a unit and need recall assistance')
                                            : (isRTL ? 'تواصل معنا عبر واتساب لمعرفة موعد التوفر' : 'Contact us via WhatsApp to know when it\'s back')}
                                    </p>
                                    <a
                                        href={`https://wa.me/201558245974?text=${encodeURIComponent(
                                            isRecalled
                                                ? (isRTL
                                                    ? `مرحباً، أحتاج مساعدة بخصوص استدعاء المنتج: ${productName}`
                                                    : `Hi, I need help with a product recall: ${productName}`)
                                                : (isRTL
                                                    ? `مرحباً، أريد أن أعرف متى سيتوفر: ${productName}`
                                                    : `Hi, I want to know when this will be available: ${productName}`)
                                        )}`}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        onClick={() => trackWhatsappClick('product')}
                                        className="inline-flex items-center justify-center gap-2 px-6 py-3 bg-green-500 hover:bg-green-600 text-white font-bold rounded-xl transition-all shadow-lg shadow-green-500/30"
                                    >
                                        <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
                                            <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z" />
                                        </svg>
                                        {isRTL ? 'أبلغني عند التوفر' : 'Notify Me When Available'}
                                    </a>
                                </div>
                                {/* Show related products prominently */}
                                {relatedProducts.length > 0 && (
                                    <div className="p-4 bg-blue-50 dark:bg-blue-900/20 rounded-xl border border-blue-100 dark:border-blue-800">
                                        <p className="text-sm font-bold text-blue-700 dark:text-blue-300 mb-1">
                                            {isRTL ? 'شاهد منتجات بديلة متوفرة أدناه' : 'See available alternatives below'}
                                        </p>
                                    </div>
                                )}
                            </div>
                        )}

                        {/* Quality Badges removed — trust signals already covered by ProductGuarantees Trust Matrix below */}
                        {siblingComparison && (
                            <SiblingQuickCompare data={siblingComparison} locale={locale} />
                        )}
                    </div>
                </article>
            </div>

            {/* Product Details */}
            <div className="container mx-auto px-3 sm:px-4 py-8 md:py-12">
                {/* Sticky Scrollspy Section Jump Tabs — keeps 5,000+ words in SSR HTML while giving 1-tap access */}
                {(() => {
                    const sectionTabs: ProductSectionTabItem[] = [
                        ...(productDesc ? [{ id: 'overview', label: isRTL ? 'الوصف والتفاصيل' : 'Overview', icon: '📋' }] : []),
                        { id: 'specs', label: isRTL ? 'المواصفات' : 'Specs', icon: '📊' },
                        ...(productDetail?.benchTest ? [{ id: 'bench-test', label: isRTL ? 'نتائج المعمل' : 'Lab Test', icon: '🔬' }] : []),
                        { id: 'comparison', label: isRTL ? 'المقارنة' : 'Compare', icon: '⚖️' },
                        { id: 'faqs', label: isRTL ? 'الأسئلة' : 'FAQs', icon: '❓' },
                        { id: 'reviews', label: isRTL ? 'التقييمات' : 'Reviews', icon: '⭐' },
                    ];
                    return <ProductSectionTabs items={sectionTabs} isRTL={isRTL} />;
                })()}

                <div className="bg-white dark:bg-gray-900 rounded-2xl border border-gray-100 dark:border-gray-800 shadow-lg max-w-full">
                    {/* Features section removed — same data already in Description (narrative) + Specifications (table) */}

                    {/* Warranty-record lookup — placed right before shipping & payment info */}
                    <div className="px-2 pt-6 md:px-4 md:pt-8">
                        <BrandVerification brand={product.brand} locale={locale} />
                    </div>

                    {/* Delivery, warranty and returns */}
                    <section className="p-6 md:p-8 border-b border-gray-100 dark:border-gray-800">
                        <ProductGuarantees
                            sku={product.slug}
                            userGovernorate={userGovernorate}
                            locale={locale}
                            deliveryStats={deliveryIntelligence}
                        />
                    </section>

                    {/* Description Section — title visible, body collapsed (content stays in HTML) */}
                    {productDesc && (
                        <section id="overview" tabIndex={-1} className="p-6 md:p-8 border-b border-gray-100 dark:border-gray-800 cv-auto scroll-mt-32 md:scroll-mt-40" aria-label={isRTL ? 'وصف المنتج' : 'Product Description'}>
                            <CollapsibleSection
                                summary={
                                    <h2 className="text-2xl font-bold flex items-center gap-2 text-gray-900 dark:text-white">
                                        <SvgIcon name="clipboard" className="w-6 h-6" />
                                        {tProduct('details')}
                                    </h2>
                                }
                            >
                                <div
                                    className="prose prose-lg dark:prose-invert max-w-none"
                                    dangerouslySetInnerHTML={{
                                        __html: isRTL
                                            ? localizeArabicBrandHtml(localizeInternalLinks(sanitizeHtml(productDesc), locale))
                                            : localizeInternalLinks(sanitizeHtml(productDesc), locale),
                                    }}
                                />
                            </CollapsibleSection>
                        </section>
                    )}

                    {/* Product specifications — collapsed by default to shorten the page */}
                    <section id="specs" tabIndex={-1} className="p-6 md:p-8 border-b border-gray-100 dark:border-gray-800 scroll-mt-32 md:scroll-mt-40" aria-label={isRTL ? 'مواصفات المنتج' : 'Product Specifications'}>
                      <CollapsibleSection
                        summary={
                            <h2 className="text-2xl font-bold flex items-center gap-2">
                                <span>📊</span>
                                {tProduct('specifications')}
                            </h2>
                        }
                      >
                        <table className="w-full text-sm md:text-base table-fixed">
                            <colgroup>
                                <col className="w-[40%]" />
                                <col className="w-[60%]" />
                            </colgroup>
                            <thead className="sr-only">
                                <tr>
                                    <th>{isRTL ? 'المواصفة' : 'Specification'}</th>
                                    <th>{isRTL ? 'القيمة' : 'Value'}</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                                <tr>
                                    <td className="py-4 text-gray-600 dark:text-gray-400">{tProduct('brand')}</td>
                                    <td className="py-4 font-bold text-end text-gray-900 dark:text-white">{brandDisplay}</td>
                                </tr>
                                {activeSku && (
                                    <tr>
                                        <td className="py-4 text-gray-600 dark:text-gray-400">{tProduct('sku')}</td>
                                        <td className="py-4 font-bold font-mono text-end text-gray-900 dark:text-white">{activeSku}</td>
                                    </tr>
                                )}
                                <tr>
                                    <td className="py-4 text-gray-600 dark:text-gray-400">{tProduct('category')}</td>
                                    <td className="py-4 font-bold text-end text-gray-900 dark:text-white">{translatedCategory}</td>
                                </tr>
                                <tr>
                                    <td className="py-4 text-gray-600 dark:text-gray-400">
                                        {isRTL ? 'ضمان كايرو فولت' : 'CairoVolt warranty'}
                                    </td>
                                    <td className="py-4 font-bold text-end text-gray-900 dark:text-white">
                                        {warrantyPolicy.months ? (
                                            <>
                                                {isRTL ? `${warrantyPolicy.months} شهرًا — ` : `${warrantyPolicy.months} months — `}
                                                <Link href={warrantyHref} className="text-blue-600 dark:text-blue-400 hover:underline">
                                                    {isRTL ? 'راجع الشروط' : 'see terms'}
                                                </Link>
                                            </>
                                        ) : (
                                            <Link href={warrantyHref} className="text-blue-600 dark:text-blue-400 hover:underline">
                                                {isRTL ? 'راجع الشروط المكتوبة للمنتج' : 'See the written product terms'}
                                            </Link>
                                        )}
                                    </td>
                                </tr>
                                {lastUpdated && (
                                    <tr>
                                        <td className="py-4 text-gray-600 dark:text-gray-400">
                                            {isRTL ? 'آخر تحديث لبيانات المنتج' : 'Product data last updated'}
                                        </td>
                                        <td className="py-4 font-bold text-end text-gray-900 dark:text-white">
                                            <time dateTime={lastUpdated.iso}>{lastUpdated.label}</time>
                                        </td>
                                    </tr>
                                )}
                                <tr>
                                    <td className="py-4 text-gray-600 dark:text-gray-400">{isRTL ? 'المخزون' : 'Stock'}</td>
                                    <td className={`py-4 font-bold text-end ${!isOutOfStock ? 'text-green-600' : 'text-red-600'}`}>
                                        {!isOutOfStock ? (isRTL ? 'متوفر' : 'Available') : (isRTL ? 'غير متوفر' : 'Out of Stock')}
                                    </td>
                                </tr>
                                {/* Product-specific specifications */}
                                {productDetail?.specifications && (Object.entries(
                                    isRTL ? localizeArabicFields(productDetail.specifications) : productDetail.specifications,
                                ) as [string, { en: string; ar: string }][]).map(([key, val]) => (
                                    <tr key={key}>
                                        {/* Arabic label for common keys; brand spellings only inside
                                            Arabic text (an unmapped Latin key stays Latin rather than
                                            becoming "vs انكر Zolo …"). Same rule as additionalProperty. */}
                                        <td className="py-4 text-gray-600 dark:text-gray-400">{isRTL
                                            ? (hasArabicLetters(arSpecLabel(key)) ? localizeArabicBrandNames(arSpecLabel(key)) : arSpecLabel(key))
                                            : key}</td>
                                        <td className="py-4 font-bold text-end text-gray-900 dark:text-white">{isRTL ? localizeArabicBrandNames(val.ar) : val.en}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                      </CollapsibleSection>
                    </section>

                    {/* Real hands-on bench test — only for products the team has measured */}
                    {productDetail?.benchTest && (
                        <BenchTestSection data={productDetail.benchTest} isRTL={isRTL} />
                    )}

                    {/* Editorial guidance, comparison and FAQs (aligned with top-to-bottom tab order) */}
                    <div className="p-6 md:p-8 border-t border-gray-100 dark:border-gray-800 cv-auto">
                        {/* Expert review + calculator — collapsed to keep the page short */}
                        <CollapsibleSection
                            summary={
                                <h3 className="text-xl font-bold flex items-center gap-2 text-gray-900 dark:text-white">
                                    <span aria-hidden>💡</span>
                                    {isRTL ? 'رأي الخبير ونصائح الشراء' : 'Expert review & buying advice'}
                                </h3>
                            }
                        >
                            <ExpertOpinion
                                productName={productName}
                                brand={translatedBrand}
                                category={category}
                                locale={locale}
                                customOpinion={isRTL
                                    ? localizeArabicBrandNames(product.expertOpinion?.ar || '')
                                    : product.expertOpinion?.en}
                            />

                            {/* BackupTimeCalculator — only for power bank products with parseable capacity */}
                            {category === 'power-banks' && parsedCapacity && (
                                <div className="border-t border-gray-100 dark:border-gray-800 my-6 pt-6">
                                    <BackupTimeCalculator
                                        locale={locale}
                                        productName={productName}
                                        batteryCapacityMah={parsedCapacity.mah}
                                        batteryWh={parsedCapacity.wh}
                                    />
                                </div>
                            )}
                        </CollapsibleSection>

                        {/* Product Comparison Table — collapsed to keep the page short */}
                        <div id="comparison" tabIndex={-1} className="scroll-mt-32 md:scroll-mt-40">
                        <CollapsibleSection
                            className="border-t border-gray-100 dark:border-gray-800 mt-6 pt-6"
                            summary={
                                <h3 className="text-xl font-bold flex items-center gap-2 text-gray-900 dark:text-white">
                                    <span aria-hidden>⚖️</span>
                                    {isRTL ? 'قارن مع منتجات مشابهة' : 'Compare with similar products'}
                                </h3>
                            }
                        >
                            <ProductComparisonTable
                                product={{
                                    slug: product.slug,
                                    brand: product.brand,
                                    price: activePrice,
                                    translations: {
                                        en: { name: product.translations?.en?.name || product.slug },
                                        ar: { name: localizeArabicBrandNames(product.translations?.ar?.name || product.slug) }
                                    }
                                }}
                                locale={locale}
                            />
                        </CollapsibleSection>
                        </div>

                        {/* Smart Product FAQs (Prioritize Specific Layout) */}
                        <div id="faqs" tabIndex={-1} className="border-t border-gray-100 dark:border-gray-800 my-6 pt-6 scroll-mt-32 md:scroll-mt-40">
                            {/* Pass specific FAQs if they exist */}
                            {currentTranslation?.faqs && currentTranslation.faqs.length > 0 ? (
                                <div className="my-8">
                                    <CollapsibleSection
                                        summary={
                                            <h3 className="text-xl font-bold flex items-center gap-2 text-gray-900 dark:text-white">
                                                <SvgIcon name="question" className="w-5 h-5" />
                                                {isRTL ? 'أسئلة شائعة عن المنتج' : 'Product FAQs'}
                                            </h3>
                                        }
                                    >
                                        <div className="space-y-3">
                                            {currentTranslation.faqs.map((faq, idx) => (
                                                <details key={idx} className="group bg-gray-50 dark:bg-gray-800/50 rounded-xl border border-gray-100 dark:border-gray-800/50 open:bg-blue-50/50 dark:open:bg-blue-900/10">
                                                    <summary className="flex items-center justify-between p-4 cursor-pointer font-medium text-gray-800 dark:text-gray-200">
                                                        <span>{faq.question}</span>
                                                        <span className="text-xl group-open:rotate-180 transition-transform text-blue-500">
                                                            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" /></svg>
                                                        </span>
                                                    </summary>
                                                    {/* Answers may carry internal links (sibling models, category
                                                        pages). Rendering them as a plain string printed the raw
                                                        <a href=…> markup as visible text on 64 answers across the
                                                        catalogue. Same sanitize + locale-aware link pipeline the
                                                        description already uses, so the i18n quarantine still holds. */}
                                                    <p
                                                        className="px-4 pb-4 text-gray-600 dark:text-gray-400 text-sm leading-relaxed [&_a]:text-blue-700 [&_a]:underline dark:[&_a]:text-blue-400"
                                                        dangerouslySetInnerHTML={{
                                                            __html: isRTL
                                                                ? localizeArabicBrandHtml(localizeInternalLinks(sanitizeHtml(faq.answer), locale))
                                                                : localizeInternalLinks(sanitizeHtml(faq.answer), locale),
                                                        }}
                                                    />
                                                </details>
                                            ))}
                                        </div>
                                    </CollapsibleSection>
                                </div>
                            ) : (
                                <ProductFAQ
                                    categorySlug={category}
                                    locale={locale}
                                    t={tFAQ}
                                />
                            )}
                        </div>
                    </div>
                </div>
            </div>

            {/* "Why Choose" section removed — shortDescription already shown above + keyword pills = potential stuffing */}

            {/* Verified Customer Reviews Section */}
            <div id="reviews" tabIndex={-1} className="container mx-auto px-4 py-8 cv-auto scroll-mt-32 md:scroll-mt-40">
                <VerifiedReviews
                    locale={locale}
                    initialReviews={initialReviews}
                    initialAggregateRating={initialAggregateRating}
                    productSlug={product.slug}
                    productName={isRTL ? (product.translations?.ar?.name || product.slug) : (product.translations?.en?.name || product.slug)}
                />

                {/* Share Buttons — moved here, under the reviews section */}
                <div className="mt-6 pt-6 border-t border-gray-100 dark:border-gray-800">
                    <ShareButtons
                        slug={product.slug}
                        productName={productName}
                        price={activePrice}
                        locale={locale}
                    />
                </div>
            </div>
            {/* Related Products Section */}
            <div className="container mx-auto px-4 pb-8 cv-auto">
                <RelatedProducts products={relatedProducts} locale={locale} />

                {/* Related Categories (تصفح أيضاً) — الفراغ السفلي مضبوط ليلتصق بالقسم التالي */}
                <div className="[&>div]:pb-0">
                    <RelatedLinks
                        currentUrl={`/${brandLower}/${categoryLower}`}
                        locale={locale}
                        variant="pill"
                        maxLinks={4}
                    />
                </div>

                {/* Guides about this product — live articles whose body links here,
                    computed server-side (getGuidesForProduct) and passed as plain
                    {href, title} props. Plain text links, server-rendered; nothing
                    renders when no live guide links to this product. */}
                {guides.length > 0 && (
                    <nav
                        className="py-6"
                        aria-label={isRTL ? 'أدلة ومقارنات عن المنتج' : 'Guides about this product'}
                    >
                        <h3 className="text-lg font-bold mb-3 text-gray-900 dark:text-white">
                            {isRTL ? 'أدلة ومقارنات عن المنتج' : 'Guides about this product'}
                        </h3>
                        <ul className="space-y-2">
                            {guides.map((guide) => (
                                <li key={guide.href}>
                                    <Link
                                        href={guide.href}
                                        className="text-blue-700 dark:text-blue-400 hover:underline"
                                    >
                                        {guide.title}
                                    </Link>
                                </li>
                            ))}
                        </ul>
                    </nav>
                )}

                {/* منتجات أخرى من نفس الفئة — نفس عرض «قد يعجبك أيضاً» (≥13 منتجاً). القائمة
                    مأخوذة من الكتالوج (نفس الفئة/العلامة) وليست بيانات طلبات فعلية.
                    The shelf comes first, but a small shelf is topped up from the
                    brand, featured and full catalogue, so the "from this category"
                    heading is used only when every card really is on this shelf. */}
                <RelatedProducts
                    products={alsoBoughtProducts}
                    locale={locale}
                    title={alsoBoughtProducts.every((p) => p.categorySlug === (product.categorySlug || category))
                        ? (isRTL ? 'منتجات أخرى من نفس الفئة' : 'More from this category')
                        : (isRTL ? 'منتجات أخرى' : 'More products')}
                    icon="cart"
                    maxItems={16}
                />
            </div>

            {/* Mobile Sticky Action Bar — Hidden when Out of Stock */}
            {
                !isOutOfStock && (
                    <div
                        className={`lg:hidden fixed bottom-0 left-0 right-0 z-40 transition-transform duration-300 ${showStickyBar ? 'translate-y-0' : 'translate-y-full'}`}
                    >
                        <div className="sticky-footer-bar bg-zinc-900 border-t border-zinc-700 shadow-[0_-8px_25px_rgba(0,0,0,0.3)] px-3 pt-1.5 pb-[calc(0.45rem+env(safe-area-inset-bottom))]" style={{ backgroundColor: '#18181b' }}>
                            <div className="flex items-center gap-2.5">
                                {/* السعر — سطر واحد مضغوط (بلا تسمية ولا سطر منفصل للسعر القديم) */}
                                <div className="flex-shrink-0 flex items-baseline gap-1">
                                    <span className="sticky-price text-lg font-black text-white leading-none" style={{ color: '#ffffff' }}>{activePrice.toLocaleString('en-US')}</span>
                                    <span className="sticky-label text-[11px] font-medium text-zinc-400" style={{ color: '#a1a1aa' }}>{tCommon('egp')}</span>
                                    {discount.hasDiscount && activeOriginalPrice != null && (
                                        <span className="text-[10px] font-medium text-zinc-500 line-through" style={{ color: '#a1a1aa' }}>{activeOriginalPrice.toLocaleString('en-US')}</span>
                                    )}
                                    {discount.hasDiscount && (
                                        <span className="rounded-full bg-red-600 px-1.5 py-0.5 text-[9px] font-extrabold text-white leading-none">-{discount.percent}%</span>
                                    )}
                                </div>
                                {/* عداد الكمية (بدل زر واتساب) — زيادة/نقص قبل الإضافة للسلة */}
                                <div className="flex flex-shrink-0 items-center rounded-lg border border-zinc-600 overflow-hidden" style={{ borderColor: '#52525b' }}>
                                    <button
                                        type="button"
                                        onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                                        className="px-2.5 py-2 text-white font-bold text-xl leading-none hover:bg-zinc-800 transition-colors"
                                        aria-label={isRTL ? 'تقليل الكمية' : 'Decrease quantity'}
                                    >
                                        −
                                    </button>
                                    <span className="px-1 py-2 text-white font-bold text-base min-w-[1.5rem] text-center" style={{ color: '#ffffff' }}>{quantity}</span>
                                    <button
                                        type="button"
                                        onClick={() => setQuantity((q) => q + 1)}
                                        className="px-2.5 py-2 text-white font-bold text-xl leading-none hover:bg-zinc-800 transition-colors"
                                        aria-label={isRTL ? 'زيادة الكمية' : 'Increase quantity'}
                                    >
                                        +
                                    </button>
                                </div>
                                {/* CTA Button */}
                                <button
                                    onClick={handleAddToCart}
                                    data-add-to-cart
                                    className={`flex-1 px-4 py-2.5 font-bold text-white rounded-xl shadow-lg transition-all duration-200 text-base ${showAddedFeedback
                                        ? 'bg-green-600 scale-95 shadow-green-600/30'
                                        : stickyButtonClass
                                        }`}
                                >
                                    {showAddedFeedback ? (isRTL ? '✓ تم' : '✓ Added') : tProduct('addToCart')}
                                </button>
                            </div>
                        </div>
                    </div>
                )
            }

            {/* Spacer for sticky bar - only show when bar is visible and in stock */}
            {!isOutOfStock && <div className="lg:hidden h-16" />}
        </div>
    );
}
