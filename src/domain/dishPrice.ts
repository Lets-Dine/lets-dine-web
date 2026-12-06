import type { Dish } from './types';

/**
 * The dish with its menu prices, undoing any scheduled offer. The dish editor works on these: it must never read an
 * offer's lower price as the dish's own and save it back.
 */
export function atListPrice(dish: Dish): Dish {
  if (dish.listPrice === undefined && dish.variants.every((v) => v.listPrice === undefined)) return dish;
  return {
    ...dish,
    price: dish.listPrice ?? dish.price,
    listPrice: undefined,
    variants: dish.variants.map((v) => ({ ...v, price: v.listPrice ?? v.price, listPrice: undefined })),
  };
}

/**
 * A dish fetched on its own, priced as the menu the diner is looking at prices it. The single-dish endpoint knows nothing of
 * scheduled offers, and the cart prices from the menu, so the detail page must agree with the menu or it shows one price and charges another.
 */
export function withMenuPrices(detail: Dish, onMenu: Dish | undefined): Dish {
  if (!onMenu) return detail;
  return {
    ...detail,
    price: onMenu.price,
    listPrice: onMenu.listPrice,
    variants: detail.variants.map((v) => {
      const priced = onMenu.variants.find((m) => m.id === v.id);
      return priced ? { ...v, price: priced.price, listPrice: priced.listPrice } : v;
    }),
  };
}

/**
 * The menu with the offers running right now applied, the way the server prices an order: the biggest percentage covering a dish
 * (by dish, or by its category) comes off its price and each variant's, `Math.round` of the same fraction, so a till never
 * shows a figure the order won't charge. The menu price stays in `listPrice`.
 */
export function applyLiveOffers(dishes: Dish[], rules: { dishIds: string[]; categoryId: string | null; percentOff: number }[]): Dish[] {
  if (rules.length === 0) return dishes;
  const cut = (price: number, percent: number) => price - Math.round(price * (percent / 100));
  return dishes.map((dish) => {
    const percent = Math.max(0, ...rules.filter((r) => (r.dishIds.length > 0 ? r.dishIds.includes(dish.id) : r.categoryId === dish.categoryId)).map((r) => r.percentOff));
    if (percent === 0) return dish;
    return {
      ...dish,
      price: cut(dish.price, percent),
      listPrice: dish.price,
      variants: dish.variants.map((v) => ({ ...v, price: cut(v.price, percent), listPrice: v.price })),
    };
  });
}
