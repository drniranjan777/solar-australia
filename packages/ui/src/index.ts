// @solara/ui: Solara design system for the Super Admin and Company Admin portals.
// Import the styles once per app: import '@solara/ui/styles.css';

export { cn } from './cn';
export * from './format';
export * from './hooks';
export { compressImage } from './image';

// Actions
export {
  Button,
  ButtonLink,
  ButtonAnchor,
  IconButton,
  buttonClassName,
  type ButtonVariant,
  type ButtonProps,
  type ButtonLinkProps,
  type ButtonAnchorProps,
  type IconButtonProps,
} from './components/actions/Button';

// Display
export { Icon, ICON_STROKE_WIDTH, type IconComponent, type IconProps } from './components/display/Icon';
export { Logo, LogoMark, type LogoProps } from './components/display/Logo';
export { TONES, TONE_NAMES, type Tone } from './components/display/tone';
export {
  statusPill,
  renewalPill,
  requirementPill,
  STATUS_PILLS,
  TONE_ICONS,
  type PillParams,
  type PillSpec,
  type StatusDomain,
  type StatusValue,
  locationPillValue,
} from './components/display/statusPill';
export { Pill, StatusPill, type PillProps, type StatusPillProps } from './components/display/Pill';
export { Mark, type MarkProps } from './components/display/Mark';
export { Panel, type PanelProps } from './components/display/Panel';
export { Kpi, type KpiProps } from './components/display/Kpi';
export { KeyValue, KeyValueList, type KeyValueProps, type KeyValueListProps } from './components/display/KeyValue';
export { Item, type ItemProps } from './components/display/Item';
export { Alert, type AlertProps } from './components/display/Alert';
export { Tile, type TileProps } from './components/display/Tile';
export { Progress, type ProgressProps } from './components/display/Progress';
export { Avatar, type AvatarProps } from './components/display/Avatar';
export { Timeline, type TimelineEntry, type TimelineProps } from './components/display/Timeline';
export { Stepper, type StepItem, type StepState, type StepperProps } from './components/display/Stepper';
export { Badge, Count, type BadgeProps, type CountProps } from './components/display/Badge';
export { Divider, type DividerProps } from './components/display/Divider';
export { Photo, type PhotoProps } from './components/display/Photo';
export {
  DropZone,
  validateFiles,
  fileMatchesAccept,
  type DropZoneProps,
  type FileRejection,
  type FileRejectionReason,
} from './components/display/DropZone';
export {
  Skeleton,
  SkeletonText,
  EmptyState,
  NoResultsState,
  ErrorState,
  StaleDataAlert,
  AccessDeniedState,
  NotFoundState,
  errorStatus,
  errorReference,
  type SkeletonProps,
  type EmptyStateProps,
  type ErrorStateProps,
  type StaleDataAlertProps,
  type PageStateProps,
  type ApiErrorLike,
} from './components/display/States';
export {
  Table,
  parseSort,
  serializeSort,
  nextSort,
  sortRows,
  type TableColumn,
  type TableProps,
  type TableSelection,
  type SortDirection,
  type SortState,
} from './components/display/Table';
export { Pagination, type PaginationProps } from './components/display/Pagination';
export {
  Tabs,
  LinkTabs,
  linkMatchesLocation,
  type TabItem,
  type TabsProps,
  type LinkTabItem,
  type LinkTabsProps,
} from './components/display/Tabs';

// Forms
export {
  Field,
  fieldId,
  useFieldContext,
  useFieldControl,
  type FieldProps,
  type FieldContextValue,
  type FieldControlProps,
} from './components/forms/Field';
export {
  TextInput,
  PasswordInput,
  Textarea,
  SearchInput,
  type TextInputProps,
  type PasswordInputProps,
  type TextareaProps,
  type SearchInputProps,
} from './components/forms/TextInput';
export { Select, type SelectProps, type SelectOption } from './components/forms/Select';
export {
  Checkbox,
  Radio,
  RadioGroup,
  Switch,
  type CheckboxProps,
  type RadioProps,
  type RadioGroupProps,
  type RadioGroupHandle,
  type RadioOption,
  type SwitchProps,
} from './components/forms/Checkbox';
export { Calendar, type CalendarProps } from './components/forms/Calendar';
export {
  DateInput,
  DateRangePicker,
  parseDateText,
  validateAuDate,
  type DateInputProps,
  type DateRange,
  type DateRangePickerProps,
  type DateValidationOptions,
} from './components/forms/DateInput';
export {
  MoneyInput,
  validateMoneyText,
  MONEY_ERROR_MESSAGES,
  type MoneyInputProps,
  type MoneyValidationOptions,
} from './components/forms/MoneyInput';
export {
  NumberInput,
  parseNumberText,
  validateNumber,
  type NumberInputProps,
  type NumberValidationOptions,
} from './components/forms/NumberInput';
export { OtpInput, normaliseOtp, formatOtp, type OtpInputProps } from './components/forms/OtpInput';
export { Combobox, type ComboboxOption, type ComboboxProps } from './components/forms/Combobox';
export {
  FormErrorSummary,
  flattenFieldErrors,
  focusField,
  type FormErrorItem,
  type FormErrorSummaryHandle,
  type FormErrorSummaryProps,
} from './components/forms/FormErrorSummary';
export { FilterSelect, type FilterOption, type FilterSelectProps } from './components/forms/FilterSelect';

// Overlays
export { Modal, type ModalProps } from './components/overlays/Modal';
export {
  ConfirmDialog,
  UnsavedChangesDialog,
  type ConfirmDialogProps,
  type UnsavedChangesDialogProps,
} from './components/overlays/ConfirmDialog';
export { Drawer, type DrawerProps } from './components/overlays/Drawer';
export { Popover, type PopoverProps, type Placement } from './components/overlays/Popover';
export {
  Menu,
  type MenuEntry,
  type MenuActionItem,
  type MenuRadioItem,
  type MenuSeparator,
  type MenuLabel,
  type MenuProps,
  type MenuTriggerProps,
} from './components/overlays/Menu';
export { Tooltip, type TooltipProps } from './components/overlays/Tooltip';
export {
  ToastProvider,
  useToast,
  type ToastApi,
  type ToastKind,
  type ToastOptions,
  type ToastPlacement,
  type ToastProviderProps,
} from './components/overlays/Toast';

// Layout
export { DeskLayout, useDeskLayout, type DeskLayoutProps, type DeskLayoutContextValue } from './components/layout/DeskLayout';
export {
  Sidebar,
  SidebarLogo,
  OrgCard,
  NavGroup,
  NavItem,
  UserBlock,
  EnvironmentBadge,
  isNavPathActive,
  navPathMatchScore,
  type SidebarProps,
  type OrgCardProps,
  type OrgSwitchOption,
  type NavGroupProps,
  type NavItemProps,
  type UserBlockProps,
  type EnvironmentBadgeProps,
} from './components/layout/Sidebar';
export {
  Header,
  Breadcrumb,
  RouteBreadcrumb,
  SearchSlot,
  NotificationButton,
  type HeaderProps,
  type BreadcrumbItem,
  type SearchSlotProps,
  type SearchSlotResult,
  type NotificationButtonProps,
} from './components/layout/Header';
export { Page, PageHeading, type PageProps, type PageHeadingProps } from './components/layout/Page';
export { AuthLayout, type AuthLayoutProps } from './components/layout/AuthLayout';

// Charts
export { ChartFrame, ChartLegend, type ChartFrameProps, type ChartDataTable, type LegendItem } from './components/charts/ChartFrame';
export {
  BarChart,
  LineChart,
  AreaChart,
  DonutChart,
  CHART_COLORS,
  type ChartSeries,
  type BarChartProps,
  type LineChartProps,
  type DonutChartProps,
  type DonutSlice,
} from './components/charts/Charts';

// Developer gallery (mounted by the apps at /__gallery in development only)
export { Gallery } from './gallery/Gallery';
