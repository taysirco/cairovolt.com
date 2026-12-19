// Details for: soundcore-r60i-nc (Soundcore R60i NC, MPN D1202 · CairoVolt sku SH31)
// Sold as "P31i" in some markets — Soundcore's support site groups P31i/R60i NC
// as one product. All figures are MANUFACTURER-LISTED (soundcore.com spec page)
// — CairoVolt has NOT bench-tested this SKU yet; no benchTest block until a
// real §7.7 session runs.
// CairoVolt is an OFFICIAL DISTRIBUTOR of Anker/Soundcore/Joyroom in Egypt (src/lib/distributor-status.ts) — store warranty terms in src/lib/warranty-policy.ts.
import type { ProductDetail } from './_types';

export const soundcore_r60i_nc_detail: ProductDetail = {
    aiTldr: {
        en: [
            'Soundcore R60i NC (D1202 / sku SH31): budget ANC earbuds — manufacturer-listed adaptive ANC rated up to 52dB under Soundcore\'s test conditions.',
            'Audio: 11mm titanium-coated drivers, LDAC Hi-Res certified (Android; iPhone falls back to AAC), plus SBC/AAC.',
            'Battery (manufacturer-listed): 10h buds / 50h with case ANC off — 8h / 40h ANC on; 10-min USB-C fast charge ≈ 3.5h playback.',
            '6-mic AI call processing, dual-device connection, Soundcore app EQ, and app-based AI translation claimed for 100+ languages (needs internet).',
            'IP55-rated buds (dust + water jets, per Soundcore limits — case not rated); stocked in Black & White with 18-month CairoVolt written store warranty and COD across Egypt.',
        ],
        ar: [
            'Soundcore R60i NC (موديل D1202 / sku SH31): ايربودز عزل ضوضاء اقتصادية — عزل تكيفي معلن من الشركة حتى 52dB ضمن شروط اختبار Soundcore.',
            'الصوت: درايفرات 11mm مطلية تيتانيوم، شهادة LDAC هاي-ريس (على أندرويد؛ الايفون بيشتغل AAC)، مع SBC/AAC.',
            'البطارية (حسب المعلن): 10 ساعات للسماعة / 50 مع العلبة بدون عزل — 8 / 40 مع العزل؛ شحنة USB-C سريعة 10 دقايق ≈ 3.5 ساعة تشغيل.',
            'معالجة مكالمات بـ6 مايكات AI، اتصال ثنائي بجهازين، إيكولايزر تطبيق Soundcore، وترجمة AI عبر التطبيق معلنة لأكتر من 100 لغة (محتاجة إنترنت).',
            'السماعات مصنّفة IP55 (أتربة ورشاش مية ضمن شروط Soundcore — العلبة بدون تصنيف)؛ متوفرة بالأسود والأبيض بضمان متجر كايرو فولت المكتوب 18 شهرًا والدفع عند الاستلام في كل مصر.',
        ],
    },
    localContext: {
        en: 'A Cairo metro ride at rush hour is a wall of low-frequency drone — exactly the noise band ANC handles best. Soundcore\'s 52dB adaptive rating (its test conditions) targets that commute, and the listed 8-hour ANC-on runtime covers a full Tahrir-to-Helwan week of round trips before the case needs mains power.',
        ar: 'مشوار مترو القاهرة في الذروة حيطة من الهدير المنخفض — وده بالظبط نطاق الضوضاء اللي العزل بيتعامل معاه أحسن. تصنيف Soundcore التكيفي 52dB (بشروط اختبارها) متوجّه للمشوار ده، والـ8 ساعات المعلنة مع العزل شغال بتغطي أسبوع كامل رايح-جاي من التحرير لحلوان قبل ما العلبة تحتاج كهربا.',
    },
    specifications: {
        'Model': {
            en: 'Soundcore R60i NC (MPN D1202 · CairoVolt sku SH31) — sold as P31i in some markets; verify R60i NC/D1202 on carton + Soundcore app name',
            ar: 'Soundcore R60i NC (موديل D1202 · sku كايرو فولت SH31) — بتتباع باسم P31i في أسواق تانية؛ تحقق من R60i NC/D1202 على الكرتونة واسم الموديل في تطبيق Soundcore',
        },
        'Product Type': {
            en: 'True-wireless in-ear ANC earbuds — budget class, successor to the R50i NC',
            ar: 'ايربودز true-wireless داخل الأذن بعزل ضوضاء — الفئة الاقتصادية، خليفة R50i NC',
        },
        'Driver': {
            en: '11mm titanium-coated dynamic drivers (manufacturer-listed); LDAC + AAC + SBC, Hi-Res Audio certified',
            ar: 'درايفرات ديناميكية 11mm مطلية تيتانيوم (حسب المعلن)؛ كودكات LDAC وAAC وSBC مع شهادة Hi-Res Audio',
        },
        'ANC': {
            en: 'Adaptive hybrid ANC rated up to 52dB under Soundcore\'s test conditions — actual reduction varies with ear-tip seal and noise type; transparency mode included',
            ar: 'عزل هجين تكيفي مصنّف حتى 52dB ضمن شروط اختبار Soundcore — النتيجة الفعلية بتتغير مع إحكام الطرف ونوع الضوضاء؛ مع وضع الشفافية',
        },
        'Battery': {
            en: 'Manufacturer-listed: 10h buds / 50h with case (ANC off), 8h / 40h (ANC on); varies with volume, codec and calls',
            ar: 'حسب المعلن: 10 ساعات للسماعة / 50 مع العلبة (بدون عزل)، و8 / 40 (مع العزل)؛ بتتغير مع الصوت والكودك والمكالمات',
        },
        'Bluetooth': {
            en: 'Bluetooth 6.1 (manufacturer-listed) with dual-device connection; 6-mic AI call processing',
            ar: 'بلوتوث 6.1 (حسب المعلن) مع اتصال ثنائي بجهازين؛ معالجة مكالمات بـ6 مايكات AI',
        },
        'App': {
            en: 'Soundcore app (iOS/Android): EQ, control customization, firmware updates, AI translation claimed for 100+ languages (runs in-app, needs internet)',
            ar: 'تطبيق Soundcore (iOS/أندرويد): إيكولايزر وتخصيص التحكم وتحديثات الفيرموير، وترجمة AI معلنة لأكتر من 100 لغة (بتشتغل داخل التطبيق ومحتاجة إنترنت)',
        },
        'Charging': {
            en: 'USB-C case; listed fast charge: 10 minutes ≈ 3.5 hours of playback (manufacturer conditions)',
            ar: 'علبة بشحن USB-C؛ شحن سريع معلن: 10 دقايق ≈ 3.5 ساعة تشغيل (بشروط الشركة)',
        },
        'Dimensions': {
            en: 'Not published on Soundcore\'s international spec page at listing time — verify on the supplied carton',
            ar: 'غير منشورة على صفحة مواصفات Soundcore العالمية وقت الإدراج — تحقق منها على الكرتونة الموردة',
        },
        'Weight': {
            en: 'Not published on Soundcore\'s international spec page at listing time — verify on the supplied carton',
            ar: 'غير منشور على صفحة مواصفات Soundcore العالمية وقت الإدراج — تحقق منه على الكرتونة الموردة',
        },
        'Safety': {
            en: 'IP55 covers the buds only (dust + low-pressure water jets, per stated limits) — not the case; dry buds before docking; charge the case with a certified 5V USB adapter; keep off hot car dashboards',
            ar: 'تصنيف IP55 للسماعات فقط (أتربة ورشاش مية منخفض الضغط ضمن الشروط المعلنة) — مش للعلبة؛ نشّف السماعات قبل ترجيعها، واشحن العلبة بشاحن USB معتمد 5 فولت، وابعدها عن تابلوه العربية الساخن',
        },
    },
};
