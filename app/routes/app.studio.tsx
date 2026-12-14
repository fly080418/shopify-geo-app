import { useEffect, useState } from "react";
import type {
  ActionFunctionArgs,
  HeadersFunction,
  LoaderFunctionArgs,
} from "@remix-run/node";
import { json } from "@remix-run/node";
import {
  Link,
  useActionData,
  useLoaderData,
  useNavigation,
  useRouteError,
  useSearchParams,
  useSubmit,
} from "@remix-run/react";
import { boundary } from "@shopify/shopify-app-remix/server";
import { Banner, Page } from "@shopify/polaris";
import {
  AI_QUERY_LIMITS,
  authenticate,
  getMonthlyShopSettings,
  IMAGE_GEN_LIMITS,
  IMAGE_PACKS,
  isWhitelistedStagingShop,
} from "../shopify.server";
import prisma from "../db.server";
import {
  addProductMediaFromUrl,
  fetchShopifyProductById,
  fetchShopifyProducts,
  saveGeoSchemaMetafield,
} from "../services/shopify-sync.server";
import { buildProductJsonLd } from "../services/geo-analyzer.server";
import {
  generateTemplateProductImage,
  IMAGE_TEMPLATES,
  suggestCategoryVisualConcepts,
  type CategoryVisualPlan,
} from "../services/image-studio.server";

/**
 * 将 AI 商品图同步到 Shopify 相册的同时，自动更新该商品的 Product JSON-LD ImageObject 与 imageAltText，
 * 形成「AI 生图 → GEO 结构化输入源」闭环。
 */
async function syncImageAndGeoSchema(params: {
  admin: Parameters<typeof addProductMediaFromUrl>[0];
  shop: string;
  productId: string;
  imageUrl: string;
  altText: string;
}): Promise<boolean> {
  await addProductMediaFromUrl(
    params.admin,
    params.productId,
    params.imageUrl,
    params.altText
  );
  try {
    const [existing, settings, liveProd] = await Promise.all([
      prisma.productGeoRecord.findUnique({
        where: { shop_productId: { shop: params.shop, productId: params.productId } },
      }),
      prisma.shopSettings.findUnique({ where: { shop: params.shop } }),
      fetchShopifyProductById(params.admin, params.productId).catch(() => null),
    ]);
    // 绝不把第三方临时 URL 写进 JSON-LD，必须使用 Shopify 永久 CDN 链接 (liveProd.imageUrl)
    if (existing?.isOptimized && liveProd?.imageUrl) {
      let faqs: Array<{ question: string; answer: string }> = [];
      try {
        faqs = JSON.parse(existing.faqJson || "[]") as Array<{
          question: string;
          answer: string;
        }>;
      } catch {
        faqs = [];
      }
      const updatedSchema = buildProductJsonLd({
        shopDomain: settings?.primaryDomain || params.shop,
        product: { ...liveProd, imageAltText: params.altText },
        aiSummary: existing.aiSummary,
        imageAltText: params.altText,
        faqs,
      });
      await saveGeoSchemaMetafield(params.admin, params.productId, updatedSchema, faqs);
      await prisma.productGeoRecord.update({
        where: { shop_productId: { shop: params.shop, productId: params.productId } },
        data: { imageAltText: params.altText, schemaJsonLd: updatedSchema },
      });
      return true;
    }
  } catch (geoErr) {
    console.warn("syncImageAndGeoSchema JSON-LD update skipped:", geoErr);
  }
  return false;
}

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);
  const shop = session.shop;
  const url = new URL(request.url);
  let settings = await getMonthlyShopSettings(shop);

  // 严格验单 + 防重放：必须向 Shopify GraphQL 验证 AppPurchaseOneTime.status === "ACTIVE" 且未处理过才发放积分
  let packPurchasedNotice = "";
  let packPurchasedError = "";
  const rawChargeId = url.searchParams.get("charge_id");
  if (url.searchParams.get("pack_purchased") === "1" && rawChargeId) {
    const cleanChargeId = rawChargeId.replace(/[^0-9]/g, "");
    if (cleanChargeId) {
      const alreadyProcessed = await prisma.processedCharge
        .findUnique({ where: { chargeId: cleanChargeId } })
        .catch(() => null);
      if (!alreadyProcessed) {
        const gid = `gid://shopify/AppPurchaseOneTime/${cleanChargeId}`;
        try {
          const verifyRes = await admin.graphql(
            `#graphql
              query VerifyOneTimeCharge($id: ID!) {
                node(id: $id) {
                  ... on AppPurchaseOneTime {
                    id
                    status
                    test
                    price {
                      amount
                    }
                  }
                }
              }
            `,
            { variables: { id: gid } }
          );
          const verifyJson = (await verifyRes.json()) as {
            data?: {
              node?: {
                status?: string;
                test?: boolean;
                price?: { amount?: string | number };
              } | null;
            };
          };
          const node = verifyJson.data?.node;
          const allowTestCharges = process.env.SHOPIFY_BILLING_TEST === "true";
          if (node?.status === "ACTIVE" && (!node.test || allowTestCharges)) {
            // 严格按 Shopify 返回的实付金额反推档位，并在同一数据库事务内防重放 + 发放积分
            const paidAmount = parseFloat(String(node.price?.amount || "0"));
            const matchedPack =
              paidAmount >= IMAGE_PACKS.value.priceUsd - 0.01
                ? IMAGE_PACKS.value
                : paidAmount >= IMAGE_PACKS.lite.priceUsd - 0.01
                  ? IMAGE_PACKS.lite
                  : null;
            if (matchedPack) {
              const [, updatedSettings] = await prisma.$transaction([
                prisma.processedCharge.create({
                  data: {
                    chargeId: cleanChargeId,
                    shop,
                    credits: matchedPack.credits,
                  },
                }),
                prisma.shopSettings.update({
                  where: { shop },
                  data: { extraImageCredits: { increment: matchedPack.credits } },
                }),
              ]);
              settings = updatedSettings;
              packPurchasedNotice = `Verified $${paidAmount.toFixed(2)} payment! Added +${matchedPack.credits} AI Image Credits (never expire).`;
            } else {
              packPurchasedError = "Payment amount did not match any valid credit pack. Please contact support.";
            }
          } else {
            packPurchasedError = "Payment verification did not pass (charge inactive or test mode disabled). Please contact support if you were charged.";
          }
        } catch (verifyErr) {
          console.error("VerifyOneTimeCharge failed:", verifyErr);
          packPurchasedError = "Unable to verify payment right now. Please refresh or contact support.";
        }
      }
    }
  }

  const baseLimit = IMAGE_GEN_LIMITS[settings.plan] ?? 4;
  const imageGenLimit = baseLimit + settings.extraImageCredits;
  const products = await fetchShopifyProducts(admin, 50);
  // 若通过深链 ?productId=... 传入第 2 页以后的商品，精准单查并置顶，绝不回退写错 1 号商品
  const deepLinkId = url.searchParams.get("productId");
  if (deepLinkId && !products.some((p) => p.id === deepLinkId)) {
    const extra = await fetchShopifyProductById(admin, deepLinkId).catch(() => null);
    if (extra) products.unshift(extra);
  }

  return json({
    shop,
    plan: settings.plan,
    imageGenCount: settings.imageGenCount,
    imageGenLimit,
    extraImageCredits: settings.extraImageCredits,
    packPurchasedNotice,
    packPurchasedError,
    hasApiKey: Boolean(process.env.ARK_API_KEY),
    products: products.map((p) => ({
      id: p.id,
      title: p.title,
      productType: p.productType,
      imageUrl: p.imageUrl || "",
      imageAltText: p.imageAltText || "",
    })),
    templates: IMAGE_TEMPLATES.map((t) => ({
      id: t.id,
      name: t.name,
      nameZh: t.nameZh,
      badge: t.badge,
      description: t.description,
      descriptionZh: t.descriptionZh,
      accent: t.accent,
      previewImage: t.previewImage,
      transparent: Boolean(t.transparent),
    })),
  });
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);
  const shop = session.shop;
  const formData = await request.formData();
  const intent = String(formData.get("intent") || "generate");
  const productId = String(formData.get("productId") || "");

  if (intent === "buy_image_pack") {
    const packKey = String(formData.get("pack") || "value") === "lite" ? "lite" : "value";
    const pack = IMAGE_PACKS[packKey];
    // 仅允许白名单内的 Staging 自测店模拟加购到账，防止外部店铺白嫖
    if (isWhitelistedStagingShop(shop)) {
      await prisma.shopSettings.upsert({
        where: { shop },
        update: { extraImageCredits: { increment: pack.credits } },
        create: { shop, extraImageCredits: pack.credits },
      });
      return json({
        ok: true,
        message: `[Staging Test] Simulated $${pack.priceUsd} checkout — added +${pack.credits} AI Image Credits (never expire)!`,
      });
    }

    const appUrl =
      process.env.SHOPIFY_APP_URL ||
      new URL(request.url).origin;
    const res = await admin.graphql(
      `#graphql
        mutation BuyImageCreditPack($name: String!, $price: MoneyInput!, $returnUrl: URL!, $test: Boolean) {
          appPurchaseOneTimeCreate(name: $name, price: $price, returnUrl: $returnUrl, test: $test) {
            confirmationUrl
            userErrors { field message }
          }
        }
      `,
      {
        variables: {
          name: `RankPulse AI Image Credits (+${pack.credits} Credits)`,
          price: { amount: pack.priceUsd, currencyCode: "USD" },
          returnUrl: `${appUrl}/app/studio?pack_purchased=1&pack=${packKey}`,
          test: process.env.SHOPIFY_BILLING_TEST === "true",
        },
      }
    );
    const jsonRes = (await res.json()) as {
      data?: {
        appPurchaseOneTimeCreate?: {
          confirmationUrl?: string;
          userErrors?: Array<{ message: string }>;
        };
      };
    };
    const errs = jsonRes.data?.appPurchaseOneTimeCreate?.userErrors || [];
    const confirmationUrl = jsonRes.data?.appPurchaseOneTimeCreate?.confirmationUrl;
    if (errs.length > 0 || !confirmationUrl) {
      return json(
        { ok: false, error: errs[0]?.message || "Unable to create one-time image pack checkout." },
        { status: 400 }
      );
    }
    return json({ ok: true, confirmationUrl });
  }

  const quality: "1K" | "2K" = String(formData.get("quality") || "2K") === "1K" ? "1K" : "2K";
  const creditCost = quality === "2K" ? 2 : 1;

  if (intent === "batch_studio_optimize") {
    const settings = await getMonthlyShopSettings(shop);
    const imageGenLimit =
      (IMAGE_GEN_LIMITS[settings.plan] ?? 4) + settings.extraImageCredits;
    const remaining = Math.max(0, imageGenLimit - settings.imageGenCount);
    const maxItems = Math.min(3, Math.floor(remaining / creditCost));
    if (maxItems <= 0) {
      return json(
        {
          ok: false,
          error: `Insufficient AI Image Credits (${remaining} left, need ${creditCost} per ${quality} render). Buy a credit pack or upgrade.`,
        },
        { status: 403 }
      );
    }

    const rawIds = String(formData.get("productIds") || "");
    const productIds = rawIds
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, maxItems);
    const templateId = String(formData.get("templateId") || "studio_white");
    const customPrompt = String(formData.get("customPrompt") || "");
    const customNote = String(formData.get("customNote") || "");
    const autoSync = formData.get("autoSync") === "true";

    const targets = (
      await Promise.all(
        productIds.map((id) => fetchShopifyProductById(admin, id).catch(() => null))
      )
    ).filter((p): p is NonNullable<typeof p> => Boolean(p));
    if (targets.length === 0) {
      return json({ ok: false, error: "Please select at least 1 product." }, { status: 400 });
    }

    const batchResults: Array<{
      productId: string;
      title: string;
      imageUrl: string;
      synced: boolean;
    }> = [];

    for (const target of targets) {
      // 每张图独立原子预扣，防止并发超发；单张失败自动回滚并继续下一张
      const claimed = await prisma.shopSettings.updateMany({
        where: { shop, imageGenCount: { lte: imageGenLimit - creditCost } },
        data: { imageGenCount: { increment: creditCost } },
      });
      if (claimed.count === 0) break;

      try {
        const result = await generateTemplateProductImage({
          sourceImageUrl: target.imageUrl,
          productTitle: target.title,
          productType: target.productType,
          templateId,
          quality,
          customPrompt: customPrompt || undefined,
          customNote,
        });
        let synced = false;
        if (autoSync) {
          await syncImageAndGeoSchema({
            admin,
            shop,
            productId: target.id,
            imageUrl: result.imageUrl,
            altText: target.imageAltText || `${target.title} — AI studio optimized photo`,
          });
          synced = true;
        }
        batchResults.push({
          productId: target.id,
          title: target.title,
          imageUrl: result.imageUrl,
          synced,
        });
      } catch (itemErr) {
        console.error(`Batch image failed for ${target.title}:`, itemErr);
        await prisma.shopSettings
          .update({ where: { shop }, data: { imageGenCount: { decrement: creditCost } } })
          .catch(() => {});
      }
    }

    return json({
      ok: true,
      batchResults,
      message: `Batch optimized ${batchResults.length} product images (2K PNG)${
        autoSync ? " and synced to Shopify galleries" : ""
      }!`,
    });
  }

  if (intent === "one_click_optimize") {
    const settings = await getMonthlyShopSettings(shop);
    const imageGenLimit =
      (IMAGE_GEN_LIMITS[settings.plan] ?? 4) + settings.extraImageCredits;
    const claimed = await prisma.shopSettings.updateMany({
      where: { shop, imageGenCount: { lte: imageGenLimit - creditCost } },
      data: { imageGenCount: { increment: creditCost } },
    });
    if (claimed.count === 0) {
      return json(
        {
          ok: false,
          productId,
          error: `Insufficient AI Image Credits (need ${creditCost} credits for ${quality}). Buy a credit pack ($9 / $19) or upgrade.`,
        },
        { status: 403 }
      );
    }

    const autoSync = formData.get("autoSync") === "true";
    const target = productId ? await fetchShopifyProductById(admin, productId).catch(() => null) : null;
    if (!target) {
      await prisma.shopSettings
        .update({ where: { shop }, data: { imageGenCount: { decrement: creditCost } } })
        .catch(() => {});
      return json({ ok: false, error: "Product not found." }, { status: 404 });
    }

    try {
      // 1. 自动分析同类目头部店铺拍法
      const visualPlan = await suggestCategoryVisualConcepts({
        productTitle: target.title,
        productType: target.productType,
        price: `${target.price} ${target.currencyCode}`,
        description: target.description,
      });
      const bestConcept = visualPlan.concepts[0];

      // 2. 自动调用 Seedream 5.5 生成无水印主图
      const result = await generateTemplateProductImage({
        sourceImageUrl: target.imageUrl,
        productTitle: target.title,
        productType: target.productType,
        templateId: bestConcept?.id || "studio_white",
        quality,
        customPrompt: bestConcept?.prompt,
      });

      // 3. 若勾选自动同步，直接写回 Shopify 商品相册
      let synced = false;
      if (autoSync) {
        await syncImageAndGeoSchema({
          admin,
          shop,
          productId: target.id,
          imageUrl: result.imageUrl,
          altText: target.imageAltText || `${target.title} — AI studio optimized photo`,
        });
        synced = true;
      }

      return json({
        ok: true,
        synced,
        productId: target.id,
        visualPlan,
        generatedUrl: result.imageUrl,
        size: result.size,
        model: result.model,
        message: synced
          ? `1-Click Smart Optimize complete! Generated 2K "${bestConcept?.title}" image and synced to Shopify gallery!`
          : `1-Click Smart Optimize complete! Generated 2K "${bestConcept?.title}" image — click Sync to apply to Shopify.`,
      });
    } catch (err) {
      await prisma.shopSettings
        .update({ where: { shop }, data: { imageGenCount: { decrement: creditCost } } })
        .catch(() => {});
      return json(
        {
          ok: false,
          productId: target.id,
          error: err instanceof Error ? err.message : String(err),
        },
        { status: 500 }
      );
    }
  }

  if (intent === "analyze_category") {
    const quotaSettings = await getMonthlyShopSettings(shop);
    const maxQueries = AI_QUERY_LIMITS[quotaSettings.plan] ?? 5;
    const claimed = await prisma.shopSettings.updateMany({
      where: { shop, aiQueryCount: { lte: maxQueries - 1 } },
      data: { aiQueryCount: { increment: 1 } },
    });
    if (claimed.count === 0) {
      return json(
        {
          ok: false,
          error: `Reached your ${quotaSettings.plan} AI query limit (${quotaSettings.aiQueryCount}/${maxQueries}). Upgrade for more category leader analyses.`,
        },
        { status: 403 }
      );
    }
    const target = productId ? await fetchShopifyProductById(admin, productId).catch(() => null) : null;
    if (!target) {
      await prisma.shopSettings
        .update({ where: { shop }, data: { aiQueryCount: { decrement: 1 } } })
        .catch(() => {});
      return json({ ok: false, error: "Product not found." }, { status: 404 });
    }
    try {
      const visualPlan = await suggestCategoryVisualConcepts({
        productTitle: target.title,
        productType: target.productType,
        price: `${target.price} ${target.currencyCode}`,
        description: target.description,
      });
      return json({
        ok: true,
        productId: target.id,
        visualPlan,
        message: `Analyzed top-ranking "${target.productType || target.title}" stores and generated 3 custom visual concepts!`,
      });
    } catch (err) {
      await prisma.shopSettings
        .update({ where: { shop }, data: { aiQueryCount: { decrement: 1 } } })
        .catch(() => {});
      return json(
        {
          ok: false,
          error: err instanceof Error ? err.message : "Category analysis failed (credit refunded).",
        },
        { status: 500 }
      );
    }
  }

  if (intent === "sync_to_shopify") {
    const generatedUrl = String(formData.get("generatedUrl") || "");
    const altText = String(formData.get("altText") || "");
    if (!productId || !generatedUrl) {
      return json(
        { ok: false, error: "Missing productId or generated image URL." },
        { status: 400 }
      );
    }
    try {
      const geoSynced = await syncImageAndGeoSchema({
        admin,
        shop,
        productId,
        imageUrl: generatedUrl,
        altText,
      });
      return json({
        ok: true,
        synced: true,
        generatedUrl,
        productId,
        message: geoSynced
          ? "Synced AI image to Shopify gallery & updated Product JSON-LD ImageObject!"
          : "Synced AI image to Shopify gallery!",
      });
    } catch (err) {
      return json(
        {
          ok: false,
          generatedUrl,
          productId,
          error: err instanceof Error ? err.message : String(err),
        },
        { status: 500 }
      );
    }
  }

  // 原子条件预扣图片积分（防止双标签页并发刷图），失败自动回滚
  const settings = await getMonthlyShopSettings(shop);
  const imageGenLimit =
    (IMAGE_GEN_LIMITS[settings.plan] ?? 4) + settings.extraImageCredits;
  const claimed = await prisma.shopSettings.updateMany({
    where: { shop, imageGenCount: { lte: imageGenLimit - creditCost } },
    data: { imageGenCount: { increment: creditCost } },
  });
  if (claimed.count === 0) {
    return json(
      {
        ok: false,
        productId,
        error: `Insufficient AI Image Credits (need ${creditCost} credits for ${quality}). Buy a credit pack ($9 / $19) or upgrade.`,
      },
      { status: 403 }
    );
  }

  const templateId = String(formData.get("templateId") || "studio_white");
  const customPrompt = String(formData.get("customPrompt") || "");
  const customNote = String(formData.get("customNote") || "");
  const target = productId ? await fetchShopifyProductById(admin, productId).catch(() => null) : null;
  if (!target) {
    await prisma.shopSettings
      .update({ where: { shop }, data: { imageGenCount: { decrement: creditCost } } })
      .catch(() => {});
    return json({ ok: false, error: "Product not found." }, { status: 404 });
  }

  try {
    const result = await generateTemplateProductImage({
      sourceImageUrl: target.imageUrl,
      productTitle: target.title,
      productType: target.productType,
      templateId,
      quality,
      customPrompt: customPrompt || undefined,
      customNote,
    });
    return json({
      ok: true,
      synced: false,
      productId: target.id,
      templateId,
      generatedUrl: result.imageUrl,
      size: result.size,
      model: result.model,
      message: `Generated 2K product image (${result.size}) with Seedream!`,
    });
  } catch (err) {
    await prisma.shopSettings
      .update({ where: { shop }, data: { imageGenCount: { decrement: creditCost } } })
      .catch(() => {});
    return json(
      {
        ok: false,
        productId: target.id,
        error: err instanceof Error ? err.message : String(err),
      },
      { status: 500 }
    );
  }
};

export default function AiImageStudioPage() {
  const data = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>() as
    | {
        ok?: boolean;
        synced?: boolean;
        productId?: string;
        generatedUrl?: string;
        confirmationUrl?: string;
        visualPlan?: CategoryVisualPlan;
        batchResults?: Array<{
          productId: string;
          title: string;
          imageUrl: string;
          synced: boolean;
        }>;
        size?: string;
        message?: string;
        error?: string;
      }
    | undefined;
  const navigation = useNavigation();
  const submit = useSubmit();
  const [searchParams] = useSearchParams();

  const initialProductId =
    searchParams.get("productId") || data.products[0]?.id || "";
  const [selectedProductId, setSelectedProductId] = useState(initialProductId);
  const [selectedTemplateId, setSelectedTemplateId] = useState(
    data.templates[0]?.id || "studio_white"
  );
  const [selectedCustomPrompt, setSelectedCustomPrompt] = useState("");
  const [cachedPlan, setCachedPlan] = useState<{
    productId: string;
    plan: CategoryVisualPlan;
  } | null>(null);
  const [generatedHistory, setGeneratedHistory] = useState<
    Array<{ url: string; templateId: string; productId: string; size: string }>
  >([]);
  const [selectedGeneratedUrl, setSelectedGeneratedUrl] = useState("");
  const [customNote, setCustomNote] = useState("");
  const [autoSync, setAutoSync] = useState(true);
  const [quality, setQuality] = useState<"1K" | "2K">("1K");
  const [studioMode, setStudioMode] = useState<"quick" | "custom">("quick");
  const [batchSelectedIds, setBatchSelectedIds] = useState<string[]>(
    data.products.slice(0, 3).map((p) => p.id)
  );
  const [isZh, setIsZh] = useState(false);

  useEffect(() => {
    if (actionData?.confirmationUrl) {
      window.open(actionData.confirmationUrl, "_top");
    }
    if (actionData?.generatedUrl && actionData?.productId && !actionData?.synced) {
      const url = actionData.generatedUrl;
      const pid = actionData.productId;
      setSelectedGeneratedUrl(url);
      setGeneratedHistory((prev) => {
        if (prev.some((x) => x.url === url)) return prev;
        return [
          {
            url,
            templateId: selectedTemplateId,
            productId: pid,
            size: actionData.size || "2K",
          },
          ...prev,
        ].slice(0, 6);
      });
    }
    if (actionData?.visualPlan && actionData?.productId) {
      setCachedPlan({
        productId: actionData.productId,
        plan: actionData.visualPlan,
      });
      const first = actionData.visualPlan.concepts[0];
      if (first) {
        setSelectedTemplateId(first.id);
        setSelectedCustomPrompt(first.prompt);
      }
    }
  }, [actionData]);

  useEffect(() => {
    const saved = window.localStorage.getItem("rp_ui_locale");
    setIsZh(saved === "zh");
  }, []);

  const selectedProduct = data.products.find((p) => p.id === selectedProductId);
  const isBusy = navigation.state !== "idle";
  const activeIntent = navigation.formData?.get("intent");

  const productHistory = generatedHistory.filter(
    (h) => h.productId === selectedProduct?.id
  );
  const generatedUrl =
    (selectedGeneratedUrl &&
    productHistory.some((h) => h.url === selectedGeneratedUrl)
      ? selectedGeneratedUrl
      : "") ||
    (actionData?.productId === selectedProduct?.id ? actionData?.generatedUrl : "") ||
    productHistory[0]?.url ||
    "";

  const activePlan =
    cachedPlan && selectedProduct && cachedPlan.productId === selectedProduct.id
      ? cachedPlan.plan
      : null;

  const handleBatchStudioOptimize = () => {
    if (batchSelectedIds.length === 0) return;
    const fd = new FormData();
    fd.append("intent", "batch_studio_optimize");
    fd.append("productIds", batchSelectedIds.join(","));
    fd.append("templateId", selectedTemplateId);
    fd.append("quality", quality);
    if (selectedCustomPrompt) {
      fd.append("customPrompt", selectedCustomPrompt);
    }
    fd.append("customNote", customNote);
    fd.append("autoSync", String(autoSync));
    submit(fd, { method: "post" });
  };

  const handleOneClickOptimize = () => {
    if (!selectedProduct) return;
    const fd = new FormData();
    fd.append("intent", "one_click_optimize");
    fd.append("productId", selectedProduct.id);
    fd.append("quality", quality);
    fd.append("autoSync", String(autoSync));
    submit(fd, { method: "post" });
  };

  const handleAnalyzeCategory = () => {
    if (!selectedProduct) return;
    const fd = new FormData();
    fd.append("intent", "analyze_category");
    fd.append("productId", selectedProduct.id);
    submit(fd, { method: "post" });
  };

  const handleGenerate = () => {
    if (!selectedProduct) return;
    const fd = new FormData();
    fd.append("intent", "generate");
    fd.append("productId", selectedProduct.id);
    fd.append("templateId", selectedTemplateId);
    fd.append("quality", quality);
    if (selectedCustomPrompt) {
      fd.append("customPrompt", selectedCustomPrompt);
    }
    fd.append("customNote", customNote);
    submit(fd, { method: "post" });
  };

  const handleSyncToShopify = () => {
    if (!selectedProduct || !generatedUrl) return;
    const fd = new FormData();
    fd.append("intent", "sync_to_shopify");
    fd.append("productId", selectedProduct.id);
    fd.append("generatedUrl", generatedUrl);
    fd.append(
      "altText",
      selectedProduct.imageAltText ||
        `${selectedProduct.title} — AI studio product photo`
    );
    submit(fd, { method: "post" });
  };

  const remainingCredits = Math.max(0, data.imageGenLimit - data.imageGenCount);

  return (
    <Page
      title={isZh ? "AI 商品图工作室 (Seedream 5.5)" : "AI Image Studio (Seedream 5.5)"}
      subtitle={
        isZh
          ? "按高转化电商模板一键优化商品主图，保持原商品不变形，满意直接同步至 Shopify 相册"
          : "1-click template product photography powered by Seedream 5.5 — keep product intact, upgrade lighting & background"
      }
      backAction={{ content: isZh ? "返回仪表盘" : "Dashboard", url: "/app" }}
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 18, paddingBottom: 32 }}>
        {/* 独立图片生成额度条 */}
        <div
          className="rp-card"
          style={{
            padding: "12px 18px",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
            flexWrap: "wrap",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <span className={`rp-pill ${remainingCredits > 0 ? "rp-pill-green" : "rp-pill-red"}`}>
              {isZh ? "AI 生图额度" : "AI Image Credits"}: {data.imageGenCount} / {data.imageGenLimit}
            </span>
            <span style={{ fontSize: 12, color: "#64748b" }}>
              {isZh
                ? `剩余 ${remainingCredits} 积分（1K 标清 = 1 积分 · 2K 高清 = 2 积分）`
                : `${remainingCredits} credits left (1K Standard = 1 cr · 2K HD = 2 cr)`}
            </span>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <button
              type="button"
              className="rp-btn-secondary rp-btn-sm"
              disabled={isBusy}
              onClick={() => {
                const fd = new FormData();
                fd.append("intent", "buy_image_pack");
                fd.append("pack", "lite");
                submit(fd, { method: "post" });
              }}
            >
              {isZh ? "+ 40 积分 ($9)" : "+ 40 Credits ($9)"}
            </button>
            <button
              type="button"
              className="rp-btn-primary rp-btn-sm"
              disabled={isBusy}
              onClick={() => {
                const fd = new FormData();
                fd.append("intent", "buy_image_pack");
                fd.append("pack", "value");
                submit(fd, { method: "post" });
              }}
            >
              {isZh ? "+ 120 积分 ($19 超值)" : "+ 120 Credits ($19 Best Value)"}
            </button>
            <Link to="/app/billing" className="rp-btn-secondary rp-btn-sm" style={{ textDecoration: "none" }}>
              {isZh ? "升级套餐 ↗" : "Upgrade Plan ↗"}
            </Link>
          </div>
        </div>

        {data.packPurchasedNotice && (
          <Banner tone="success" title={isZh ? "图片包已到账" : "Image Pack Credited"}>
            <p>{data.packPurchasedNotice}</p>
          </Banner>
        )}

        {data.packPurchasedError && (
          <Banner tone="critical" title={isZh ? "支付验证未通过" : "Payment Verification Issue"}>
            <p>{data.packPurchasedError}</p>
          </Banner>
        )}
        {!data.hasApiKey && (
          <Banner
            tone="warning"
            title={isZh ? "尚未配置 ARK_API_KEY" : "ARK_API_KEY not configured"}
          >
            <p>
              {isZh
                ? "请在 Cloud Run 环境变量中添加 ARK_API_KEY 与 ARK_IMAGE_MODEL=doubao-seedream-5-5-261028 后即可一键出图。"
                : "Add ARK_API_KEY and ARK_IMAGE_MODEL=doubao-seedream-5-5-261028 to your Cloud Run environment variables to enable generation."}
            </p>
          </Banner>
        )}

        {actionData?.error && (
          <Banner tone="critical" title={isZh ? "操作失败" : "Generation failed"}>
            <p>{actionData.error}</p>
          </Banner>
        )}

        {actionData?.ok && actionData?.message && (
          <Banner tone="success" title={isZh ? "完成" : "Success"}>
            <p>{actionData.message}</p>
          </Banner>
        )}

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "minmax(320px, 1.05fr) minmax(320px, 1.15fr)",
            gap: 20,
            alignItems: "start",
          }}
        >
          {/* 左侧：极简双模式操作区 */}
          <div className="rp-card" style={{ padding: 20, display: "flex", flexDirection: "column", gap: 16 }}>
            {/* 模式切换 Tab */}
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "1fr 1fr",
                gap: 6,
                padding: 4,
                background: "#f1f5f9",
                borderRadius: 10,
              }}
            >
              <button
                type="button"
                onClick={() => setStudioMode("quick")}
                style={{
                  padding: "8px 10px",
                  borderRadius: 8,
                  border: "none",
                  cursor: "pointer",
                  fontSize: 13,
                  fontWeight: 700,
                  background: studioMode === "quick" ? "#ffffff" : "transparent",
                  color: studioMode === "quick" ? "#0f172a" : "#64748b",
                  boxShadow:
                    studioMode === "quick" ? "0 1px 4px rgba(15,23,42,0.08)" : "none",
                }}
              >
                {isZh ? "⚡ 一键智能优化" : "⚡ 1-Click Smart"}
              </button>
              <button
                type="button"
                onClick={() => setStudioMode("custom")}
                style={{
                  padding: "8px 10px",
                  borderRadius: 8,
                  border: "none",
                  cursor: "pointer",
                  fontSize: 13,
                  fontWeight: 700,
                  background: studioMode === "custom" ? "#ffffff" : "transparent",
                  color: studioMode === "custom" ? "#0f172a" : "#64748b",
                  boxShadow:
                    studioMode === "custom" ? "0 1px 4px rgba(15,23,42,0.08)" : "none",
                }}
              >
                {isZh ? "🎨 精调模板与头部拍法" : "🎨 Templates & Director"}
              </button>
            </div>

            <div>
              <div style={{ fontSize: 13, fontWeight: 700, color: "#0f172a", marginBottom: 8 }}>
                {isZh ? "选择商品（锁死原商品形状与 Logo 不变形）" : "Select Product (Strict Anti-Hallucination Lock)"}
              </div>
              <select
                value={selectedProduct?.id || ""}
                onChange={(e) => setSelectedProductId(e.target.value)}
                style={{
                  width: "100%",
                  padding: "10px 12px",
                  borderRadius: 10,
                  border: "1px solid #cbd5e1",
                  fontSize: 13,
                  fontWeight: 600,
                  background: "#fff",
                }}
              >
                {data.products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title}
                  </option>
                ))}
              </select>
            </div>

            {/* 清晰度选择（1K 标清 = 1 积分 / 2K 高清 = 2 积分） */}
            <div style={{ display: "flex", gap: 8 }}>
              <button
                type="button"
                className={quality === "1K" ? "rp-btn-primary rp-btn-sm" : "rp-btn-secondary rp-btn-sm"}
                style={{ flex: 1 }}
                onClick={() => setQuality("1K")}
              >
                {isZh ? "标清 1K · 1 积分/张" : "Standard 1K · 1 Credit"}
              </button>
              <button
                type="button"
                className={quality === "2K" ? "rp-btn-primary rp-btn-sm" : "rp-btn-secondary rp-btn-sm"}
                style={{ flex: 1 }}
                onClick={() => setQuality("2K")}
              >
                {isZh ? "超清 2K · 2 积分/张" : "HD 2K · 2 Credits"}
              </button>
            </div>

            {studioMode === "quick" ? (
            /* 一键智能优化主图（全自动：分析头部拍法 + Seedream 5.5 出图 + 可选自动同步 Shopify） */
            <div
              style={{
                padding: 14,
                borderRadius: 12,
                background: "linear-gradient(135deg, #0f172a 0%, #064e3b 100%)",
                color: "#ffffff",
                display: "flex",
                flexDirection: "column",
                gap: 10,
              }}
            >
              <div style={{ fontSize: 14, fontWeight: 800 }}>
                {isZh ? "⚡ 一键智能优化商品图（全自动）" : "⚡ 1-Click Smart Image Optimize"}
              </div>
              <div style={{ fontSize: 12, color: "#cbd5e1" }}>
                {isZh
                  ? "自动分析同类目头部爆款拍法 → Seedream 5.5 生成 2K 无水印主图 → 可直接同步至 Shopify 商品相册"
                  : "Auto-analyze top category leaders → Generate 2K no-watermark image → Auto-sync to Shopify gallery"}
              </div>
              <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, color: "#a7f3d0", cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={autoSync}
                  onChange={(e) => setAutoSync(e.target.checked)}
                />
                {isZh ? "生成后自动同步到 Shopify 商品相册" : "Auto-sync generated image to Shopify product gallery"}
              </label>
              <button
                type="button"
                className="rp-btn-primary"
                disabled={isBusy || !selectedProduct || !data.hasApiKey || remainingCredits <= 0}
                onClick={handleOneClickOptimize}
                style={{
                  width: "100%",
                  padding: "11px 16px",
                  fontSize: 14,
                  background: "#10b981",
                  borderColor: "#10b981",
                }}
              >
                {isBusy && activeIntent === "one_click_optimize"
                  ? isZh
                    ? "⚡ 正在自动分析头部风格并生成 2K 主图（约 20 秒）..."
                    : "⚡ Analyzing leaders & generating 2K photo (~20s)..."
                  : isZh
                    ? "⚡ 立即一键智能优化主图"
                    : "⚡ 1-Click Smart Optimize Now"}
              </button>
              <div
                style={{
                  borderTop: "1px solid rgba(255,255,255,0.15)",
                  paddingTop: 10,
                  display: "flex",
                  flexDirection: "column",
                  gap: 8,
                }}
              >
                <div style={{ fontSize: 12, fontWeight: 700, color: "#e2e8f0" }}>
                  {isZh
                    ? `批量处理商品图（勾选最多 3 个，已选 ${batchSelectedIds.length} 个）`
                    : `Batch Optimize Images (Pick up to 3, selected ${batchSelectedIds.length})`}
                </div>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap", maxHeight: 84, overflowY: "auto" }}>
                  {data.products.slice(0, 12).map((p) => {
                    const checked = batchSelectedIds.includes(p.id);
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() =>
                          setBatchSelectedIds((prev) =>
                            checked
                              ? prev.filter((id) => id !== p.id)
                              : prev.length < 3
                                ? [...prev, p.id]
                                : prev
                          )
                        }
                        style={{
                          fontSize: 11,
                          padding: "3px 8px",
                          borderRadius: 999,
                          cursor: "pointer",
                          border: checked
                            ? "1px solid #34d399"
                            : "1px solid rgba(255,255,255,0.25)",
                          background: checked
                            ? "rgba(16,185,129,0.25)"
                            : "rgba(255,255,255,0.08)",
                          color: "#ffffff",
                        }}
                      >
                        {checked ? "✓ " : "+ "}
                        {p.title.slice(0, 18)}
                      </button>
                    );
                  })}
                </div>
                <button
                  type="button"
                  className="rp-btn-secondary"
                  disabled={
                    isBusy ||
                    batchSelectedIds.length === 0 ||
                    !data.hasApiKey ||
                    remainingCredits <= 0
                  }
                  onClick={handleBatchStudioOptimize}
                  style={{ width: "100%", fontSize: 13 }}
                >
                  {isBusy && activeIntent === "batch_studio_optimize"
                    ? isZh
                      ? `⚡ 正在批量生成 ${batchSelectedIds.length} 张 2K 主图...`
                      : `⚡ Batch generating ${batchSelectedIds.length} 2K images...`
                    : isZh
                      ? `⚡ 批量优化已选 ${batchSelectedIds.length} 个商品主图`
                      : `⚡ Batch Optimize ${batchSelectedIds.length} Selected Images`}
                </button>
              </div>
            </div>
            ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            {/* 同类目头部店铺视觉分析（动态定制 3 套拍摄方案） */}
            <div
              style={{
                padding: 14,
                borderRadius: 12,
                background: "linear-gradient(135deg, #ecfdf5 0%, #f0f9ff 100%)",
                border: "1px solid #a7f3d0",
                display: "flex",
                flexDirection: "column",
                gap: 10,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                <div>
                  <div style={{ fontSize: 13, fontWeight: 700, color: "#065f46" }}>
                    {isZh ? "🏆 参考同类目头部店铺动态定制方案" : "🏆 Top-Ranking Store Visual Director"}
                  </div>
                  <div style={{ fontSize: 11, color: "#047857", marginTop: 2 }}>
                    {isZh
                      ? "告别刻板模板，AI 联网分析该品类头部爆款拍法，量身生成 3 套专属方案"
                      : "Analyze top-ranking brands in this exact category & generate 3 custom shoot concepts"}
                  </div>
                </div>
                <button
                  type="button"
                  className="rp-btn-primary rp-btn-sm"
                  disabled={isBusy || !selectedProduct}
                  onClick={handleAnalyzeCategory}
                >
                  {isBusy && activeIntent === "analyze_category"
                    ? isZh
                      ? "分析头部店铺中..."
                      : "Analyzing Leaders..."
                    : isZh
                      ? "✦ 分析头部拍法"
                      : "✦ Analyze Category Leaders"}
                </button>
              </div>

              {activePlan && (
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  <div style={{ fontSize: 12, color: "#0f172a", background: "#ffffffcc", padding: "8px 10px", borderRadius: 8 }}>
                    <strong>
                      {activePlan.isFallback
                        ? isZh
                          ? "⚠ 未连接分析引擎（通用基础方案）："
                          : "⚠ Fallback General Templates: "
                        : isZh
                          ? "品类视觉建议："
                          : "Category Visual Direction: "}
                    </strong>
                    {activePlan.benchmarkInsight}
                  </div>
                  {activePlan.concepts.map((c, idx) => {
                    const active = selectedTemplateId === c.id;
                    const lowerText = `${c.title} ${c.prompt}`.toLowerCase();
                    const styleThumb = lowerText.includes("transparent")
                      ? "/templates/transparent_cutout.png"
                      : lowerText.includes("white")
                        ? "/templates/studio_white.png"
                        : lowerText.includes("lifestyle") || lowerText.includes("outdoor") || lowerText.includes("action")
                          ? "/templates/warm_lifestyle.png"
                          : idx === 0
                            ? "/templates/studio_white.png"
                            : idx === 1
                              ? "/templates/warm_lifestyle.png"
                              : "/templates/editorial_pedestal.png";
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => {
                          setSelectedTemplateId(c.id);
                          setSelectedCustomPrompt(c.prompt);
                        }}
                        style={{
                          textAlign: "left",
                          padding: "10px 12px",
                          borderRadius: 10,
                          cursor: "pointer",
                          background: active ? "#ffffff" : "#ffffffa8",
                          border: active ? "2px solid #059669" : "1px solid #cbd5e1",
                          display: "flex",
                          alignItems: "center",
                          gap: 10,
                        }}
                      >
                        <img
                          src={styleThumb}
                          alt={c.title}
                          style={{
                            width: 56,
                            height: 56,
                            borderRadius: 8,
                            objectFit: "cover",
                            border: "1px solid #e2e8f0",
                            flexShrink: 0,
                          }}
                        />
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                            <span style={{ fontSize: 13, fontWeight: 700, color: "#064e3b" }}>
                              ✦ {c.title}
                            </span>
                            <span className="rp-pill rp-pill-green">{c.benchmarkRef}</span>
                          </div>
                          <div style={{ fontSize: 11, color: "#475569", marginTop: 4 }}>
                            {c.whyItConverts}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div>
              <div style={{ fontSize: 13, fontWeight: 700, color: "#0f172a", marginBottom: 8 }}>
                {isZh ? "2. 或选择通用基础模板（白底合规 / 透明抠图等）" : "2. Or Pick a Universal Base Template"}
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr", gap: 10 }}>
                {data.templates.map((tpl) => {
                  const active = selectedTemplateId === tpl.id;
                  return (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => {
                        setSelectedTemplateId(tpl.id);
                        setSelectedCustomPrompt("");
                      }}
                      style={{
                        textAlign: "left",
                        padding: "10px 12px",
                        borderRadius: 12,
                        cursor: "pointer",
                        background: active ? "#f0fdf4" : "#ffffff",
                        border: active ? `2px solid ${tpl.accent}` : "1px solid #e2e8f0",
                        transition: "all 0.15s ease",
                        display: "flex",
                        alignItems: "center",
                        gap: 12,
                      }}
                    >
                      <div
                        style={{
                          width: 60,
                          height: 60,
                          borderRadius: 8,
                          overflow: "hidden",
                          border: "1px solid #e2e8f0",
                          flexShrink: 0,
                          background: tpl.transparent
                            ? "repeating-conic-gradient(#f1f5f9 0% 25%, #ffffff 0% 50%) 50% / 10px 10px"
                            : "#f8fafc",
                        }}
                      >
                        <img
                          src={tpl.previewImage}
                          alt={tpl.name}
                          style={{ width: "100%", height: "100%", objectFit: "cover" }}
                        />
                      </div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                          <span style={{ fontSize: 13, fontWeight: 700, color: "#0f172a" }}>
                            {isZh ? tpl.nameZh : tpl.name}
                          </span>
                          <span
                            style={{
                              fontSize: 10,
                              fontWeight: 700,
                              padding: "2px 7px",
                              borderRadius: 999,
                              background: `${tpl.accent}18`,
                              color: tpl.accent,
                              whiteSpace: "nowrap",
                            }}
                          >
                            {tpl.badge}
                          </span>
                        </div>
                        <div style={{ fontSize: 11, color: "#64748b", marginTop: 4 }}>
                          {isZh ? tpl.descriptionZh : tpl.description}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <div style={{ fontSize: 13, fontWeight: 700, color: "#0f172a", marginBottom: 6 }}>
                {isZh ? "3. 可选微调要求（留空即可）" : "3. Optional Styling Note"}
              </div>
              <input
                type="text"
                value={customNote}
                onChange={(e) => setCustomNote(e.target.value)}
                placeholder={
                  isZh
                    ? "例如：加一点冬季雪地反光 / 柔和暖色调..."
                    : "e.g. subtle winter snow reflection, warm afternoon light..."
                }
                style={{
                  width: "100%",
                  padding: "10px 12px",
                  borderRadius: 10,
                  border: "1px solid #cbd5e1",
                  fontSize: 13,
                  boxSizing: "border-box",
                }}
              />
            </div>

            <button
              type="button"
              className="rp-btn-primary"
              disabled={isBusy || !selectedProduct || !data.hasApiKey || remainingCredits <= 0}
              onClick={handleGenerate}
              style={{ width: "100%", padding: "12px 16px", fontSize: 14 }}
            >
              {remainingCredits <= 0
                ? isZh
                  ? "图片额度已用完 — 请升级套餐"
                  : "Image Credits Used Up — Upgrade Plan"
                : isBusy && activeIntent === "generate"
                ? isZh
                  ? "✦ Seedream 5.5 正在生成 2K 高清图（约 15 秒）..."
                  : "✦ Generating 2K Image with Seedream 5.5 (~15s)..."
                : isZh
                  ? "✦ 按所选模板生成 2K 优化图"
                  : "✦ Generate 2K Optimized Product Image"}
            </button>
            </div>
            )}
          </div>

          {/* 右侧：原图 vs AI 优化图对比 */}
          <div className="rp-card" style={{ padding: 20, display: "flex", flexDirection: "column", gap: 16 }}>
            <div style={{ fontSize: 14, fontWeight: 700, color: "#0f172a" }}>
              {isZh ? "效果对比（原图 vs AI 优化图）" : "Before & After Comparison"}
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
              <div>
                <div style={{ fontSize: 12, fontWeight: 600, color: "#64748b", marginBottom: 6 }}>
                  {isZh ? "Shopify 原图" : "Original Product Image"}
                </div>
                <div
                  style={{
                    aspectRatio: "1 / 1",
                    borderRadius: 12,
                    border: "1px solid #e2e8f0",
                    background: "#f8fafc",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    overflow: "hidden",
                  }}
                >
                  {selectedProduct?.imageUrl ? (
                    <img
                      src={selectedProduct.imageUrl}
                      alt={selectedProduct.title}
                      style={{ width: "100%", height: "100%", objectFit: "contain" }}
                    />
                  ) : (
                    <span style={{ fontSize: 12, color: "#94a3b8" }}>
                      {isZh ? "该商品暂无主图（将按标题生成）" : "No image yet (text-to-image)"}
                    </span>
                  )}
                </div>
              </div>

              <div>
                <div style={{ fontSize: 12, fontWeight: 600, color: "#059669", marginBottom: 6 }}>
                  {isZh ? "✦ AI 模板优化图 (2K 无水印)" : "✦ AI Optimized (2K No Watermark)"}
                </div>
                <div
                  style={{
                    aspectRatio: "1 / 1",
                    borderRadius: 12,
                    border: generatedUrl ? "2px solid #10b981" : "1px dashed #cbd5e1",
                    background:
                      "repeating-conic-gradient(#f1f5f9 0% 25%, #ffffff 0% 50%) 50% / 16px 16px",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    overflow: "hidden",
                  }}
                >
                  {generatedUrl ? (
                    <img
                      src={generatedUrl}
                      alt="AI Optimized"
                      style={{ width: "100%", height: "100%", objectFit: "contain" }}
                    />
                  ) : (
                    <span style={{ fontSize: 12, color: "#94a3b8", textAlign: "center", padding: 12 }}>
                      {isZh
                        ? "在左侧选好模板后点击一键生成"
                        : "Pick a template on the left and click Generate"}
                    </span>
                  )}
                </div>
              </div>
            </div>

            {generatedUrl && (
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="rp-btn-primary"
                  disabled={isBusy || actionData?.synced}
                  onClick={handleSyncToShopify}
                  style={{ flex: 1 }}
                >
                  {isBusy && activeIntent === "sync_to_shopify"
                    ? isZh
                      ? "同步中..."
                      : "Syncing to Shopify..."
                    : actionData?.synced
                      ? isZh
                        ? "✓ 已同步到 Shopify 商品相册"
                        : "✓ Synced to Shopify Gallery"
                      : isZh
                        ? "✦ 一键同步到 Shopify 商品图"
                        : "✦ Sync to Shopify Product Gallery"}
                </button>
                <a
                  href={generatedUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="rp-btn-secondary"
                  style={{ textDecoration: "none", display: "inline-flex", alignItems: "center" }}
                >
                  {isZh ? "⬇ 下载 2K PNG" : "⬇ Download 2K PNG"}
                </a>
              </div>
            )}

            {productHistory.length > 1 && (
              <div style={{ marginTop: 4 }}>
                <div style={{ fontSize: 12, fontWeight: 600, color: "#64748b", marginBottom: 8 }}>
                  {isZh
                    ? `本次已生成方案对比（${productHistory.length} 张，点击切换，不重复扣额度）`
                    : `Session History (${productHistory.length} renders — click to compare)`}
                </div>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  {productHistory.map((h, idx) => (
                    <button
                      key={h.url}
                      type="button"
                      onClick={() => setSelectedGeneratedUrl(h.url)}
                      style={{
                        padding: 2,
                        borderRadius: 8,
                        border:
                          generatedUrl === h.url
                            ? "2px solid #10b981"
                            : "1px solid #cbd5e1",
                        background: "#fff",
                        cursor: "pointer",
                        width: 64,
                        height: 64,
                        overflow: "hidden",
                      }}
                      title={`#${idx + 1} (${h.size})`}
                    >
                      <img
                        src={h.url}
                        alt={`Render ${idx + 1}`}
                        style={{ width: "100%", height: "100%", objectFit: "cover", borderRadius: 6 }}
                      />
                    </button>
                  ))}
                </div>
              </div>
            )}

            {actionData?.batchResults && actionData.batchResults.length > 0 && (
              <div style={{ marginTop: 8 }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: "#065f46", marginBottom: 8 }}>
                  {isZh
                    ? `✓ 批量优化结果（${actionData.batchResults.length} 张 2K 主图）`
                    : `✓ Batch Results (${actionData.batchResults.length} 2K Images)`}
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 10 }}>
                  {actionData.batchResults.map((br) => (
                    <div
                      key={br.productId}
                      style={{
                        border: "1px solid #a7f3d0",
                        borderRadius: 10,
                        padding: 8,
                        background: "#f0fdf4",
                      }}
                    >
                      <img
                        src={br.imageUrl}
                        alt={br.title}
                        style={{
                          width: "100%",
                          aspectRatio: "1 / 1",
                          objectFit: "contain",
                          borderRadius: 6,
                          background: "#fff",
                        }}
                      />
                      <div style={{ fontSize: 11, fontWeight: 600, marginTop: 6, color: "#0f172a" }}>
                        {br.title.slice(0, 24)}
                      </div>
                      <div style={{ fontSize: 10, color: "#059669" }}>
                        {br.synced ? (isZh ? "✓ 已同步 Shopify" : "✓ Synced") : "2K PNG Ready"}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </Page>
  );
}

export function ErrorBoundary() {
  return boundary.error(useRouteError());
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
