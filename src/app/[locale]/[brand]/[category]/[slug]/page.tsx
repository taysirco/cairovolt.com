import { Suspense } from 'react';
import { getMarkdownTwinTypes } from '@/lib/markdown-twin-routes';
import { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { getFirestore } from '@/lib/firebase-admin';
import { getProductBySlug, getSmartRelatedProducts, getSmartBundleProducts, getProductsByCategory, getProductsByBrand, getFeaturedProducts, staticProducts, BRAND_FAMILIES } from '@/lib/static-products';
import ProductPageClient from './ProductPageClient';
import { ProductSchema, BreadcrumbSchema } from '@/components/schemas/ProductSchema';
import { SpeakableSchema } from '@/components/schemas/SpeakableSchema';
import { CATALOG_LASTMOD } from '@/data/catalog-lastmod.generated';
import { calculateVerifiedAggregateRating, getProductReviews as getVerifiedProductReviews } from '@/lib/verified-reviews';
import { getProductDetailAsync } from '@/data/product-details';
import { getSpin360FrameCount } from '@/lib/product-spin';
import { DeliveryStatus, LivePulseSkeleton } from '@/components/products/DeliveryStatus';
import { logger } from '@/lib/logger';
import ShareAnalytics from '@/components/content/ShareAnalytics';
import { BostaTracker } from '@/lib/bosta';
import { getMerchantProductBrandSlug, getMerchantProductUrl, isRecallAffectedSlug, SEO_NOINDEX_PRODUCT_SLUGS } from '@/lib/merchant-product-data';
import type { ProductColorVariant } from '@/lib/static-products';
import { getProductEntityMeta } from '@/lib/org-sameas';
import { getSiblingComparisonForProduct } from '@/lib/sibling-comparisons';
import { categoryContent } from '@/data/category-content';
import { categoryKeyMap } from '@/lib/category-keys';
import { getGuidesForProduct, stableStringHash } from '@/lib/blog-product-bridge';
import { unstable_cache } from 'next/cache';
import {
    getBrandDisplayName,
    localizeArabicFields,
    localizeArabicBrandContent,
    localizeArabicBrandHtml,
    localizeArabicBrandNames,
} from '@/lib/arabic-brand-names';
// ISR: Revalidate every hour + on-demand via /api/indexing webhook
// Removing headers() allows true SSG → pages served as static HTML from CDN
export const revalidate = 3600;
// Unknown slugs → framework 404, matching every sibling route ([brand],
// [brand]/[category], locations/[governorate], solutions/[slug]).
//
// With dynamicParams = true this route soft-404ed: notFound() rendered the 404
// UI but ISR served it with HTTP 200, so /anker/power-banks/<nonexistent> and
// real slugs under the wrong brand/category segment both returned 200. That is
// a soft 404 in Search Console, and it broke the status-parity contract the
// markdown surface documents (/api/markdown-negotiate correctly returned 404
// for the same URLs). Rejecting unknown params at the framework level is the
// only mechanism in this app that reliably produces a real 404.
//
// Trade-off accepted: a product that exists ONLY in Firestore (getProduct's
// fallback lookup) is not in generateStaticParams, so it now 404s until a
// rebuild. There are currently zero such products — the live sitemap, which
// explicitly enumerates Firestore products missing from staticProducts, emits
// exactly the 176 URLs a static-only build produces.
export const dynamicParams = false;

type Props = {
    params: Promise<{ locale: string; brand: string; category: string; slug: string }>;
};

export async function generateStaticParams() {
    const { staticProducts } = await import('@/lib/static-products');
    const { SEO_ALIAS_REDIRECTS } = await import('@/lib/merchant-product-data');
    const locales = ['ar', 'en'];
    return locales.flatMap(locale =>
        staticProducts
            .filter(p => !(p.slug in SEO_ALIAS_REDIRECTS))
            .map(p => ({
                locale,
                brand: p.brand.toLowerCase(),
                category: p.categorySlug.toLowerCase(),
                slug: p.slug,
            }))
    );
}

interface Product {
    id: string;
    slug: string;
    sku?: string;
    brand: string;
    categorySlug: string;
    price: number;
    originalPrice?: number;
    stock?: number;
    featured?: boolean;
    images?: Array<{ url: string; alt?: string; isPrimary?: boolean; width?: number; height?: number }>;
    translations?: {
        en?: { name?: string; description?: string; shortDescription?: string; features?: string[]; metaTitle?: string; metaDesc?: string; faqs?: Array<{ question: string; answer: string }> };
        ar?: { name?: string; description?: string; shortDescription?: string; features?: string[]; metaTitle?: string; metaDesc?: string; faqs?: Array<{ question: string; answer: string }> };
    };
    meta?: { keywords?: string; mainTerm?: string; canonical?: string };
    colorVariants?: ProductColorVariant[];
}

/**
 * Preserve the catalogue's query-specific metadata while removing only legal
 * or absolute wording that CairoVolt cannot substantiate as a manufacturer or
 * authorised representative. Product specifications and buying intent remain
 * untouched so every page keeps its distinct search value.
 */
function sanitizeCuratedMetadata(value: string | undefined, isArabic: boolean): string {
    if (!value?.trim()) return '';

    const warrantyLabel = isArabic ? 'ضمان كايرو فولت' : 'CairoVolt Warranty';
    const storeLabel = isArabic ? 'متجر كايرو فولت' : 'CairoVolt store';
    let sanitized = value;

    sanitized = sanitized
        // Do not imply a manufacturer/agent warranty; identify the store warranty.
        .replace(/\b(?:official|manufacturer(?:'s)?)\s+warranty\b/giu, warrantyLabel)
        .replace(/\bofficial\s+(?:Anker|Soundcore|Joyroom|انكر|ساوندكور|جوي\s*روم)\s+warranty\b/giu, warrantyLabel)
        .replace(/\b(?:Anker|Soundcore|Joyroom)\s+(?:official\s+)?warranty\b/giu, warrantyLabel)
        .replace(/(?:انكر|ساوندكور|جوي\s*روم)\s+(?:official\s+)?warranty\b/giu, warrantyLabel)
        .replace(/(?:الضمان\s+(?:الرسمي|المعتمد)|ضمان\s+(?:رسمي|الوكيل|الشركة\s+المصنعة|انكر|ساوندكور|جوي\s*روم))/gu, warrantyLabel)
        // CairoVolt IS an official distributor of Anker/Soundcore/Joyroom in
        // Egypt (owner-confirmed 2026-11-26, src/lib/distributor-status.ts),
        // so that status passes through. Still rewritten: an AGENT claim
        // (never granted) and any JBL distributor/dealer claim (JBL is sold
        // as an independent retailer).
        .replace(/\b(?:official|authorized|exclusive)\s+(?:(?:Anker|Soundcore|Joyroom|JBL|انكر|ساوندكور|جوي\s*روم)\s+)?agent\b/giu, storeLabel)
        .replace(/\b(?:official|authorized|exclusive)\s+JBL\s+(?:dealer|distributor|reseller)\b/giu, storeLabel)
        .replace(/(?:الوكيل\s+(?:الرسمي|المعتمد|الحصري)|وكيل\s+(?:انكر|ساوندكور|جوي\s*روم|JBL)\s+(?:رسمي|معتمد)|موزع\s+JBL\s+(?:رسمي|معتمد))/gu, storeLabel)
        // Keep the authenticity term, but remove an unsupported absolute promise.
        .replace(/\b100\s*%\s*(?:guaranteed\s+)?(original|genuine|authentic)\b/giu, '$1')
        .replace(/\b(original|genuine|authentic)\s*100\s*%(?:\s*guaranteed\b)?/giu, '$1')
        .replace(/\b100\s*%\s*guaranteed\b|\bguaranteed\s*100\s*%/giu, isArabic ? 'وفق الشروط' : 'terms apply')
        .replace(/100\s*[%٪]\s*(?:مضمون\s*)?(أصلي|اصلي|أصلية|اصلية)/gu, '$1')
        .replace(/(أصلي|اصلي|أصلية|اصلية)\s*100\s*[%٪]/gu, '$1')
        .replace(/مضمون\s*100\s*[%٪]/gu, 'وفق الشروط');

    if (isArabic) {
        sanitized = localizeArabicBrandNames(sanitized);
    }

    sanitized = sanitized
        .replace(/\s{2,}/gu, ' ')
        .replace(/\s+([,.;:!?،؛])/gu, '$1')
        .replace(/\|\s*\|/gu, '|')
        .replace(/^\s*[|•·]\s*|\s*[|•·]\s*$/gu, '')
        .trim();

    return sanitized;
}

// Default governorate for SSG — client-side detection in ProductPageClient
const DEFAULT_GOV = { slug: 'cairo', display: 'Cairo' };

/**
 * Catalogue alts are authored per image in ONE language (about half Arabic, half Latin),
 * so an English page could carry an Arabic og:image:alt and vice versa. An alt
 * matches the page when it contains Arabic letters on an Arabic page, and none
 * on an English page.
 */
function altMatchesLocale(alt: string, isArabic: boolean): boolean {
    const hasArabic = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/u.test(alt);
    return isArabic ? hasArabic : !hasArabic;
}

/**
 * A product is served only at its one true path. The brand segment must match
 * the record's public brand route (Soundcore audio/speakers live under
 * /soundcore even for legacy records whose brand field says Anker — the same
 * mapping the Merchant feed links use via getMerchantProductBrandSlug), and
 * the category segment must match the record's categorySlug. Any other
 * brand/category combination for a known slug must 404 instead of rendering
 * a 200 duplicate whose self-referential canonical endorses the wrong URL.
 * generateStaticParams builds every true path from these exact record fields,
 * so no legitimate URL can ever fail this check.
 */
function isCanonicalProductPath(
    product: Pick<Product, 'brand' | 'categorySlug'>,
    brand: string,
    category: string,
): boolean {
    if (!product.brand || !product.categorySlug) return false;
    return (
        getMerchantProductBrandSlug(product) === brand.toLowerCase() &&
        product.categorySlug.trim().toLowerCase() === category.toLowerCase()
    );
}

async function getProduct(slug: string): Promise<Product | null> {
    // First try static data
    const staticProduct = getProductBySlug(slug);
    if (staticProduct) {
        return {
            id: `static_${staticProduct.slug}`,
            ...staticProduct,
        } as Product;
    }

    // Then try Firebase (direct doc lookup using slug as doc ID — O(1))
    try {
        const db = await getFirestore();
        if (!db) return null;

        const docRef = db.collection('products').doc(slug);
        const doc = await docRef.get();

        if (!doc.exists) return null;

        return { id: doc.id, ...doc.data()! } as Product;
    } catch (error) {
        logger.warn(`Failed to fetch product ${slug} from Firebase`, error);
        return null;
    }
}

const getCachedProduct = unstable_cache(
    async (slug: string) => getProduct(slug),
    ['product-cache'],
    { revalidate: 3600, tags: ['products'] }
);

const getCachedAggregateRating = unstable_cache(
    async (slug: string) => calculateVerifiedAggregateRating(slug),
    ['aggregate-rating'],
    { revalidate: 3600, tags: ['reviews'] }
);

// Verified customer reviews (real orders, token-gated submissions) for JSON-LD.
// Mapped to plain serializable fields up-front: unstable_cache round-trips
// through JSON, so Date objects would silently become strings on cache hits.
const getCachedVerifiedReviews = unstable_cache(
    async (slug: string) => {
        // Load up to 60 so the product page can paginate (10 per "show more");
        // schema is capped separately below to keep the JSON-LD lean.
        const reviews = await getVerifiedProductReviews(slug, 60);
        return reviews.map(r => ({
            id: r.id,
            customerName: r.customerName,
            rating: r.rating,
            ...(r.title && { title: r.title }),
            reviewText: r.reviewText,
            pros: r.pros,
            cons: r.cons,
            reviewDate: new Date(r.reviewDate).toISOString().split('T')[0],
            governorate: r.governorate,
            isVerified: r.isVerified,
            helpfulCount: r.helpfulCount,
            ...(r.images && r.images.length ? { images: r.images } : {}),
        }));
    },
    ['verified-reviews-schema'],
    { revalidate: 3600, tags: ['reviews'] }
);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
    const { locale, brand, category, slug } = await params;
    const product = await getCachedProduct(slug);

    if (!product) {
        return {
            title: locale === 'ar' ? 'المنتج غير موجود' : 'Product Not Found'
        };
    }

    // Known slug under a wrong brand/category segment → 404, so no metadata
    // (canonical/hreflang) is ever emitted for a mislinked duplicate URL.
    if (!isCanonicalProductPath(product, brand, category)) {
        notFound();
    }

    const isArabic = locale === 'ar';
    const rawTranslation = product.translations?.[isArabic ? 'ar' : 'en'] || product.translations?.en || {};
    const localizedTextTranslation = isArabic
        ? localizeArabicBrandContent({ ...rawTranslation, description: '' })
        : rawTranslation;
    const t = isArabic
        ? {
            ...localizedTextTranslation,
            description: localizeArabicBrandHtml(rawTranslation.description || ''),
        }
        : rawTranslation;

    // Build product metadata from current catalogue fields.
    const productName = t.name || slug.replace(/-/g, ' ');
    const brandName = isArabic
        ? localizeArabicBrandNames(product.brand)
        : product.brand;
    const formattedPrice = new Intl.NumberFormat(isArabic ? 'ar-EG' : 'en-EG', {
        style: 'currency',
        currency: 'EGP',
        maximumFractionDigits: 0,
    }).format(product.price);

    const arFallbackTitle = `${productName} | السعر والمواصفات وضمان كايرو فولت`;

    const enFallbackTitle = `${productName} | Price, Specifications & CairoVolt Warranty`;

    const fallbackTitle = isArabic ? arFallbackTitle : enFallbackTitle;
    const fallbackDescription = isArabic
        ? `${productName} من ${brandName} بسعر ${formattedPrice}. راجع المواصفات والتوافق والتوافر ومدة ضمان كايرو فولت وشروطه في صفحة المنتج.`
        : `${productName} by ${brandName} is listed at ${formattedPrice}. Review specifications, compatibility, availability, and written CairoVolt warranty terms on the product page.`;
    const fallbackKeywords = isArabic
        ? `${productName}, ${brandName}, ${localizeArabicBrandNames(product.categorySlug)}, كايرو فولت`
        : `${productName}, ${brandName}, ${product.categorySlug.replace(/-/g, ' ')}, CairoVolt`;

    // Curated catalogue metadata is the primary SEO source. The generic copy
    // exists only for Firestore or legacy records that genuinely lack it.
    const dynamicTitle = sanitizeCuratedMetadata(t.metaTitle, isArabic) || fallbackTitle;
    const safeDescription = sanitizeCuratedMetadata(t.metaDesc, isArabic)
        || sanitizeCuratedMetadata(t.shortDescription, isArabic)
        || fallbackDescription;
    const safeKeywords = sanitizeCuratedMetadata(product.meta?.keywords, isArabic) || fallbackKeywords;

    return {
        title: { absolute: dynamicTitle },
        description: safeDescription,
        keywords: safeKeywords,
        openGraph: {
            title: dynamicTitle,
            description: safeDescription,
            siteName: isArabic ? 'كايرو فولت - مصر' : 'CairoVolt Egypt',
            type: 'article',
            images: product.images?.[0]?.url ? [{
                url: product.images[0].url.startsWith('http')
                    ? product.images[0].url
                    : `https://cairovolt.com${product.images[0].url}`,
                // Use the real descriptive alt from the product data when it is
                // written in the page's language; otherwise a localized
                // "<name> — view 1" label rather than the other language's alt.
                alt: (() => {
                    const rawAlt = product.images[0].alt?.trim();
                    if (!rawAlt) {
                        return isArabic
                            ? localizeArabicBrandNames(`${t.name} - كايرو فولت مصر`)
                            : `${t.name} - CairoVolt Egypt`;
                    }
                    if (!altMatchesLocale(rawAlt, isArabic)) {
                        return `${productName} — ${isArabic ? 'صورة' : 'view'} 1`;
                    }
                    return isArabic ? localizeArabicBrandNames(rawAlt) : rawAlt;
                })(),
                // Real pixel size of the file when the catalogue records it
                // (most primaries are 1080×1080). The old hard-coded 1200×630
                // matched none of them, so it is omitted when unknown.
                ...(product.images[0].width && product.images[0].height ? {
                    width: product.images[0].width,
                    height: product.images[0].height,
                } : {}),
            }] : [],
            locale: isArabic ? 'ar_EG' : 'en_US',
            countryName: 'Egypt',
        },
        twitter: {
            card: 'summary_large_image',
            title: dynamicTitle,
            description: safeDescription,
            // Use product image — not the logo (logo gives zero visual context for the product)
            images: product.images?.[0]?.url ? [
                product.images[0].url.startsWith('http')
                    ? product.images[0].url
                    : `https://cairovolt.com${product.images[0].url}`
            ] : ['https://cairovolt.com/og-cover.png'],
            creator: '@cairovolt',
            site: '@cairovolt',
        },
        // Recalled / safety-disclosure SKUs stay readable for owners but must not compete in organic.
        ...(SEO_NOINDEX_PRODUCT_SLUGS.has(slug) ? {
            robots: { index: false, follow: true, googleBot: { index: false, follow: true } },
        } : {}),
        // Product-specific OG meta tags for e-commerce
        other: {
            'product:price:amount': String(product.price),
            'product:price:currency': 'EGP',
            'product:availability': (product.stock ?? 0) > 0 ? 'in stock' : 'out of stock',
            'product:condition': 'new',
            'product:brand': product.brand,
        },
        alternates: {
            canonical: isArabic
                ? `https://cairovolt.com/${brand.toLowerCase()}/${category.toLowerCase()}/${slug}`
                : `https://cairovolt.com/en/${brand.toLowerCase()}/${category.toLowerCase()}/${slug}`,
            languages: {
                'ar-EG': `https://cairovolt.com/${brand.toLowerCase()}/${category.toLowerCase()}/${slug}`,
                'en-EG': `https://cairovolt.com/en/${brand.toLowerCase()}/${category.toLowerCase()}/${slug}`,
                'x-default': `https://cairovolt.com/${brand.toLowerCase()}/${category.toLowerCase()}/${slug}`,
            },
            types: getMarkdownTwinTypes(isArabic
                ? `https://cairovolt.com/${brand.toLowerCase()}/${category.toLowerCase()}/${slug}`
                : `https://cairovolt.com/en/${brand.toLowerCase()}/${category.toLowerCase()}/${slug}`),
        },
    };
}

export default async function ProductPage({ params }: Props) {
    const { locale, brand, category, slug } = await params;
    const product = await getCachedProduct(slug);

    if (!product) {
        notFound();
    }

    // Strict path validation — a known slug under a wrong brand/category
    // segment must never render a 200 duplicate page (see isCanonicalProductPath).
    if (!isCanonicalProductPath(product, brand, category)) {
        notFound();
    }

    // Default delivery stats for SSG — client can refine via geolocation API
    const deliveryStats = BostaTracker.getRegionalStats(DEFAULT_GOV.slug, locale);

    // Product detail — computed once, used for schema + client props
    const productDetailData = (await getProductDetailAsync(slug)) || null;

    // 360° spin frame count — computed at build time from the on-disk
    // public/products/<brand>/<slug>/spin/ directory. Zero when no frames
    // exist, in which case the client viewer never mounts.
    const spin360FrameCount = getSpin360FrameCount(product.brand, slug);

    // Get static product for smart related products
    const staticProduct = getProductBySlug(slug);

    // Use smart algorithm to get related products (always returns products)
    // STRICT FILTER: Only show related products from the SAME BRAND to prevent cross-contamination
    const relatedProducts = staticProduct
        ? getSmartRelatedProducts(staticProduct, 8)
            .filter(p => {
                const family = BRAND_FAMILIES[product.brand.toLowerCase()] || [product.brand.toLowerCase()];
                return family.includes(p.brand.toLowerCase());
            })
            .map(p => ({
                id: `static_${p.slug}`,
                slug: p.slug,
                sku: p.sku, // 🧬 نمرّر بصمة SKU للسلة (كانت تُسقَط هنا → كومبو بلا sku)
                brand: p.brand,
                categorySlug: p.categorySlug,
                price: p.price,
                originalPrice: p.originalPrice,
                images: p.images?.[0] ? [{ url: p.images[0].url }] : [],
                translations: {
                    en: { name: p.translations?.en?.name },
                    ar: { name: p.translations?.ar?.name },
                },
            } as Product))
        : [];

    // Smart bundle data with reasons, discount, and daily cost
    const bundleData = staticProduct
        ? (() => {
            const result = getSmartBundleProducts(staticProduct);
            return {
                bundleProducts: result.bundleProducts.map(bp => ({
                    product: {
                        id: `static_${bp.product.slug}`,
                        slug: bp.product.slug,
                        sku: bp.product.sku, // 🧬 بصمة SKU لقطعة الكومبو — تصل للسلة ثم للـCRM
                        brand: bp.product.brand,
                        categorySlug: bp.product.categorySlug,
                        price: bp.product.price,
                        images: bp.product.images?.[0] ? [{ url: bp.product.images[0].url }] : [],
                        translations: {
                            en: { name: bp.product.translations?.en?.name },
                            ar: { name: bp.product.translations?.ar?.name },
                        },
                    } as Product,
                    slot: bp.slot,
                    reason: bp.reason,
                    pairing: bp.pairing,
                    disclosure: bp.disclosure,
                })),
                compatBlocked: result.compatBlocked,
                bundleDiscount: result.bundleDiscount,
                fullBundlePrice: result.fullBundlePrice,
                dailyCost: result.dailyCost,
                totalSavings: result.totalSavings,
            };
        })()
        : undefined;

    // «منتجات أخرى من نفس الفئة» — قائمة عريضة (≥13، حتى 16) تُعرض بنفس أسلوب
    // «قد يعجبك أيضاً» على **كل** صفحات المنتجات (سواء كان المنتج من الكتالوج
    // الثابت أو من فايرستور) — لذا نعتمد على مُعرّفات الرابط (brand / category /
    // slug) بدل staticProduct الذي قد يكون فارغاً. المصدر دائماً كتالوج المتجر
    // الثابت، مُرشَّحاً بفئة/علامة الرابط، مع شبكة أمان تضمن العدد. نستبعد المنتج
    // الحالي ومقترحات «قد يعجبك أيضاً» فلا يتكرّر منتج. ليست بيانات طلبات فعلية.
    //
    // The same-category pool is ROTATED by a stable hash of this product's slug
    // before the first 16 are taken. Walking it in catalogue order from index 0
    // meant every PDP on a large shelf (Soundcore audio: 30+ SKUs) linked the
    // same head of the list, and SKUs at positions 17+ received no PDP→PDP link
    // at all. The offset is deterministic per page (no hydration or build drift).
    const alsoBoughtProducts = (() => {
        const brandLower = brand.toLowerCase();
        const family = BRAND_FAMILIES[brandLower] || [brandLower];
        const excluded = new Set<string>([slug, ...relatedProducts.map((p) => p.slug)]);
        const categoryPool = getProductsByCategory(category).filter((p) => family.includes(p.brand.toLowerCase()));
        // Curated same-category siblings (e.g. Liberty 4 NC ↔ R50i NC) lead
        // the shelf ahead of the hash-rotated pool so priority model pairs
        // always cross-link deterministically.
        const curatedSameCategory = (staticProduct?.relatedProducts || [])
            .map((relSlug) => categoryPool.find((p) => p.slug === relSlug))
            .filter((p): p is (typeof categoryPool)[number] => Boolean(p));
        const offset = categoryPool.length > 0 ? stableStringHash(slug) % categoryPool.length : 0;
        const rotatedCategoryPool = [...categoryPool.slice(offset), ...categoryPool.slice(0, offset)];
        const pool = [
            ...curatedSameCategory,
            ...rotatedCategoryPool,
            ...getProductsByBrand(brand),
            ...getFeaturedProducts(),
            ...staticProducts, // شبكة أمان: تضمن 13+ حتى لو لم تُطابق الفئة/العلامة الكتالوج
        ];
        const seen = new Set<string>(excluded);
        const picked: typeof pool = [];
        for (const p of pool) {
            if (p.status !== 'active' || seen.has(p.slug)) continue;
            seen.add(p.slug);
            picked.push(p);
            if (picked.length >= 16) break;
        }
        return picked.map((p) => ({
            id: `static_${p.slug}`,
            slug: p.slug,
            sku: p.sku,
            brand: p.brand,
            categorySlug: p.categorySlug,
            price: p.price,
            originalPrice: p.originalPrice,
            images: p.images?.[0] ? [{ url: p.images[0].url }] : [],
            translations: {
                en: { name: p.translations?.en?.name },
                ar: { name: p.translations?.ar?.name },
            },
        } as Product));
    })();

    const isArabic = locale === 'ar';
    const sourceTranslation = product.translations?.[locale as 'ar' | 'en'] || product.translations?.en || {};
    const localizedTextTranslation = isArabic
        ? localizeArabicBrandContent({ ...sourceTranslation, description: '' })
        : sourceTranslation;
    const displayTranslation = isArabic
        ? {
            ...localizedTextTranslation,
            description: localizeArabicBrandHtml(sourceTranslation.description || ''),
        }
        : sourceTranslation;
    const productName = displayTranslation.name || '';
    const productDescription = displayTranslation.description || '';

    // The category route only exists for categoryContent entries (the route has
    // dynamicParams=false). Products in an unrouted category (e.g. anker/accessories)
    // must not emit breadcrumb links — visible or in schema — to a URL that 404s;
    // their breadcrumb falls back to the brand hub instead.
    const categoryRouteExists = Boolean(
        categoryContent[product.brand.toLowerCase()]?.[product.categorySlug.toLowerCase()]
    );

    // Localized shelf name — the same Categories message the visible breadcrumb
    // renders, so the BreadcrumbList JSON-LD says "كابلات شحن" on Arabic pages
    // instead of a title-cased English slug ("Cables").
    const tCategories = await getTranslations({ locale, namespace: 'Categories' });
    const categoryDisplayName = tCategories(categoryKeyMap[product.categorySlug.toLowerCase()] ?? 'other');

    // Live guides whose body links to this product (server-only reverse index;
    // the client component only receives the resulting {href, title} list).
    const productGuides = getGuidesForProduct(product.slug, locale, 3);
    const siblingComparison = getSiblingComparisonForProduct(product.slug, locale);

    // Canonical page URL (same helper as Product.url / Product.@id).
    const productPageUrl = getMerchantProductUrl(product, locale);
    // Last real change to this product's catalogue or details source — from
    // the content-hash change log (catalog-lastmod.generated.ts), the same
    // value the sitemap and feed.xml publish. Never the build time.
    const productLastmod = CATALOG_LASTMOD[product.slug]?.lastmod;
    const productLastmodLabel = productLastmod
        ? new Date(productLastmod).toLocaleDateString(isArabic ? 'ar-EG' : 'en-US', {
            year: 'numeric', month: 'long', day: 'numeric', timeZone: 'Africa/Cairo',
        })
        : '';

    // Fetch verified aggregate rating for Structured Data (Cached)
    const verifiedAggregateRating = await getCachedAggregateRating(slug);

    // Structured data mirrors the reviews UI: only admin-approved Firestore
    // submissions (order-backed legacy reviews + moderated product-page reviews).
    const verifiedReviews = await getCachedVerifiedReviews(slug);
    // Cap structured-data reviews at 20 to keep the JSON-LD lean; the on-page
    // list still paginates through all loaded reviews.
    const schemaReviews = verifiedReviews.slice(0, 20).map(r => ({
        author: r.customerName,
        rating: r.rating,
        reviewBody: isArabic ? localizeArabicBrandNames(r.reviewText) : r.reviewText,
        pros: r.pros
            ? (isArabic ? localizeArabicBrandContent(r.pros) : r.pros)
            : undefined,
        cons: r.cons
            ? (isArabic ? localizeArabicBrandContent(r.cons) : r.cons)
            : undefined,
        datePublished: r.reviewDate,
        location: r.governorate || undefined,
    }));

    // LCP preload — deliberately NOT hand-written here any more.
    //
    // This block used to duplicate the hero's srcset/sizes in a second file.
    // The two copies drifted: the hero <img> lost its srcSet entirely (next/image
    // overwrites a caller-supplied one with `undefined`), so it always painted the
    // 800px file while this preload still asked for the 480px file on phones —
    // two downloads, 110 KB, for one image.
    //
    // React emits the preload itself from the hero <img>, carrying that element's
    // real imageSrcSet + imageSizes + fetchPriority="high" (verified in the built
    // markup). Derived from the element instead of restated beside it, it cannot
    // drift out of sync again.

    return (
        <>
            <ProductSchema
                product={{
                    ...product,
                    sku: product.sku || product.id,
                    stock: product.stock || 0,
                    translations: {
                        en: {
                            name: product.translations?.en?.name || '',
                            description: product.translations?.en?.description || '',
                            // JSON-LD description fallback only, used (cleaned of
                            // pictographs, pipes and "Check…" segments) when the body
                            // is too thin — see buildSchemaDescription.
                            shortDescription: product.translations?.en?.shortDescription || '',
                        },
                        ar: {
                            name: localizeArabicBrandNames(product.translations?.ar?.name || ''),
                            description: localizeArabicBrandHtml(product.translations?.ar?.description || ''),
                            shortDescription: localizeArabicBrandNames(product.translations?.ar?.shortDescription || ''),
                        }
                    },
                    // Raw catalogue alt: ProductSchema applies the Arabic brand
                    // spellings itself, and only to alts that are Arabic text —
                    // localizing a Latin-only alt here produced hybrids such as
                    // "انكر 737 premium aluminum body ...".
                    images: product.images?.map(img => ({
                        url: img.url,
                        alt: img.alt || '',
                        width: img.width,
                        height: img.height,
                    })) || [],
                    colorVariants: product.colorVariants,
                }}
                locale={locale}
                aggregateRating={verifiedAggregateRating ? {
                    ratingValue: verifiedAggregateRating.ratingValue,
                    reviewCount: String(verifiedAggregateRating.reviewCount),
                    bestRating: String(verifiedAggregateRating.bestRating),
                    worstRating: String(verifiedAggregateRating.worstRating)
                } : undefined}
                reviews={schemaReviews}
                specifications={isArabic
                    ? localizeArabicFields(productDetailData?.specifications)
                    : productDetailData?.specifications}
                // Never bury a recall: a recall-programme model's JSON-LD
                // description opens with the same disclosure shown under the H1.
                leadNotice={isRecallAffectedSlug(product.slug)
                    ? productDetailData?.aiTldr?.[isArabic ? 'ar' : 'en']?.[0]
                    : undefined}
                alternateNames={getProductEntityMeta(product.slug)?.alternateNames[isArabic ? 'ar' : 'en']}
                sameAs={getProductEntityMeta(product.slug)?.sameAs}
            />

            {(() => {
                const speakableSelectors: string[] = [];
                if (productDetailData?.benchTest) speakableSelectors.push('[data-speakable="lab-verdict"]');
                if (productDetailData?.aiTldr) speakableSelectors.push('[data-speakable="ai-tldr"]');
                if (productDescription.includes('quick-answer')) speakableSelectors.push('.quick-answer');
                if (!speakableSelectors.length) return null;
                // The page's WebPage node, tied into the graph: it is about the
                // Product on this URL (same `${url}#product` @id ProductSchema
                // emits) and is part of the site-wide WebSite node.
                return (
                    <SpeakableSchema
                        locale={locale}
                        url={productPageUrl}
                        cssSelectors={speakableSelectors}
                        name={isArabic
                            ? localizeArabicBrandNames(product.translations?.ar?.name || '')
                            : (product.translations?.en?.name || '')}
                        mainEntityId={`${productPageUrl}#product`}
                        isPartOfId="https://cairovolt.com/#website"
                        dateModified={productLastmod}
                    />
                );
            })()}

            {/* Image rights/licensing structured data now lives on Product.image
                in ProductSchema. This page used to ALSO emit up to 8 standalone
                ImageObject nodes describing the same files with the same
                strings — ~6.7 KB of duplicate markup per page, and a second
                place for the licensing terms to drift out of sync. */}

            {/* BreadcrumbSchema for navigation - STRICTLY using Product Data, not URL Params.
                The category level is only asserted when its route actually exists —
                schema must never declare navigation to a 404. */}
            <BreadcrumbSchema
                items={[
                    { name: isArabic ? 'الرئيسية' : 'Home', url: `https://cairovolt.com${isArabic ? '' : '/en'}` },
                    { name: getBrandDisplayName(product.brand, locale), url: `https://cairovolt.com${isArabic ? '' : '/en'}/${product.brand.toLowerCase()}` },
                    ...(categoryRouteExists ? [{
                        name: categoryDisplayName,
                        url: `https://cairovolt.com${isArabic ? '' : '/en'}/${product.brand.toLowerCase()}/${product.categorySlug.toLowerCase()}`
                    }] : []),
                    { name: productName, url: `https://cairovolt.com${isArabic ? '' : '/en'}/${product.brand.toLowerCase()}/${product.categorySlug.toLowerCase()}/${product.slug}` },
                ]}
                locale={locale}
            />


            {/* FAQs remain visible; no FAQPage markup is asserted for this commerce page. */}

            {/* FAQSection removed — was duplicating the same product FAQ questions visible in the accordion above */}

            {/* Client-side UX components */}
            <ShareAnalytics />

            <ProductPageClient
                product={{
                    id: product.id,
                    slug: product.slug,
                    sku: product.sku,
                    brand: product.brand,
                    categorySlug: product.categorySlug,
                    price: product.price,
                    originalPrice: product.originalPrice,
                    stock: product.stock,
                    featured: product.featured,
                    images: product.images?.map(img => ({ url: img.url, alt: img.alt, isPrimary: img.isPrimary })),
                    translations: {
                        [locale]: {
                            name: displayTranslation.name,
                            description: productDescription,
                            faqs: displayTranslation.faqs,
                        },
                    } as Product['translations'],
                    // eslint-disable-next-line @typescript-eslint/no-explicit-any
                    expertOpinion: (product as any).expertOpinion,
                    // eslint-disable-next-line @typescript-eslint/no-explicit-any
                    variants: (product as any).variants,
                    colorVariants: product.colorVariants,
                } as Product}
                relatedProducts={relatedProducts}
                alsoBoughtProducts={alsoBoughtProducts}
                guides={productGuides}
                bundleData={bundleData}
                locale={locale}
                brand={brand}
                category={category}
                categoryRouteExists={categoryRouteExists}
                deliveryIntelligence={deliveryStats}
                userGovernorate={DEFAULT_GOV.display}
                initialReviews={verifiedReviews}
                initialAggregateRating={verifiedAggregateRating ? {
                    ratingValue: verifiedAggregateRating.ratingValue,
                    reviewCount: verifiedAggregateRating.reviewCount,
                } : null}
                productDetail={productDetailData ? {
                    aiTldr: productDetailData.aiTldr,
                    localContext: productDetailData.localContext,
                    specifications: productDetailData.specifications,
                    benchTest: productDetailData.benchTest,
                } : null}
                spin360FrameCount={spin360FrameCount}
                lastUpdated={productLastmod ? { iso: productLastmod.split('T')[0], label: productLastmodLabel } : undefined}
                siblingComparison={siblingComparison}
            />

            {/* Live delivery tracking — streamed dynamically via Suspense */}
            <Suspense fallback={<LivePulseSkeleton />}>
                <DeliveryStatus
                    sku={product.sku || product.id}
                    locale={locale}
                    brandColor={product.brand.toLowerCase() === 'joyroom' ? 'red' : product.brand.toLowerCase() === 'jbl' ? 'orange' : 'blue'}
                />
            </Suspense>
        </>
    );
}
