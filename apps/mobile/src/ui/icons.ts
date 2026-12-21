// One module per icon: Metro does not tree-shake, and the package root would
// bundle every Lucide icon. Icons and stroke follow design.md § 7.7.
export { default as CirclePlusIcon } from 'lucide-react-native/icons/circle-plus';
export { default as MessageCircleIcon } from 'lucide-react-native/icons/message-circle';
export { default as SearchIcon } from 'lucide-react-native/icons/search';
export { default as ShoppingBagIcon } from 'lucide-react-native/icons/shopping-bag';
export { default as UserRoundIcon } from 'lucide-react-native/icons/user-round';
export type { LucideIcon } from 'lucide-react-native';
