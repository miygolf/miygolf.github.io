import type { Field, Option } from "@/components/form/fields";
export const CONDITION: Option[] = [["like_new", "Like new"], ["excellent", "Excellent"], ["good", "Good"], ["fair", "Fair"], ["for_repair", "For repair"]].map(([value, label]) => ({ value: value!, label: label! }));
export function productFields(o: { categories: Option[]; suppliers: Option[] }): Field[] {
  return [
    { name: "classification", label: "Type", type: "select", required: true, options: [{ value: "new", label: "New" }, { value: "preloved", label: "Preloved (used)" }, { value: "refurbished", label: "Refurbished" }] },
    { name: "product_name", label: "Product name", required: true }, { name: "category_id", label: "Category", type: "select", options: o.categories, required: true }, { name: "brand", label: "Brand", half: true }, { name: "model", label: "Model", half: true },
    { name: "selling_price", label: "Selling price (RM)", type: "money", half: true }, { name: "minimum_stock", label: "Warn below", type: "qty", half: true, hint: "0 = no warning" }, { name: "sku", label: "SKU", half: true, hint: "Empty = made for you" }, { name: "supplier_id", label: "Usual supplier", type: "select", options: o.suppliers, half: true },
    { name: "track_individually", label: "Track every piece separately (serial number, condition, photos)", type: "check", when: ["classification", "new"], hint: "Preloved items are always tracked one by one" }, { name: "description", label: "Description", type: "textarea" }, { name: "is_active", label: "Active", type: "check" },
  ];
}
