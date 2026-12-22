import {
  forwardRef,
  type AnchorHTMLAttributes,
  type ButtonHTMLAttributes,
  type MouseEvent,
  type ReactNode,
} from 'react';
import { Link, type LinkProps } from 'react-router';
import { LoaderCircle } from 'lucide-react';
import { cn } from '../../cn';
import { Icon, type IconComponent } from '../display/Icon';

export type ButtonVariant = 'secondary' | 'primary' | 'sun' | 'danger' | 'danger-solid' | 'link';

const VARIANT_CLASS: Record<ButtonVariant, string | undefined> = {
  secondary: undefined,
  primary: 'primary',
  sun: 'sun',
  danger: 'danger',
  'danger-solid': 'danger solid',
  link: 'link',
};

interface ButtonVisualProps {
  /** Prototype button style: secondary (white), primary (orange), sun (orange), danger, link. */
  variant?: ButtonVariant;
  /** Leading icon (16 px). */
  icon?: IconComponent;
  /** Trailing icon, e.g. ChevronDown or ArrowRight. */
  iconAfter?: IconComponent;
  /** Stretch to the container width. */
  block?: boolean;
  /** Size to content inside block layouts (inline-flex). */
  inline?: boolean;
}

export function buttonClassName(variant: ButtonVariant = 'secondary', options: { block?: boolean; inline?: boolean; iconOnly?: boolean } = {}, className?: string): string {
  return cn('btn', VARIANT_CLASS[variant], options.block && 'btn-block', options.inline && 'btn-inline', options.iconOnly && 'icon-only', className);
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement>, ButtonVisualProps {
  /** Shows a spinner, sets aria-busy and blocks clicks while a request runs (focus stays on the button). */
  pending?: boolean;
  /** Text shown while pending, e.g. "Saving…". Defaults to the normal label. */
  pendingLabel?: ReactNode;
}

/** The prototype `.btn`. Defaults to type="button" so it never submits a form by accident. */
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'secondary', icon, iconAfter, block, inline, pending = false, pendingLabel, className, children, type = 'button', disabled, onClick, ...rest },
  ref,
) {
  const blocked = pending || disabled;
  const handleClick = (event: MouseEvent<HTMLButtonElement>) => {
    if (pending) {
      event.preventDefault();
      return;
    }
    onClick?.(event);
  };
  const iconOnly = !children && Boolean(icon);
  return (
    <button
      ref={ref}
      type={type}
      className={buttonClassName(variant, { block, inline, iconOnly }, className)}
      disabled={disabled}
      aria-disabled={blocked || undefined}
      aria-busy={pending || undefined}
      onClick={handleClick}
      {...rest}
    >
      {pending ? <Icon icon={LoaderCircle} className="spin" /> : icon ? <Icon icon={icon} /> : null}
      {pending && pendingLabel ? pendingLabel : children}
      {iconAfter && !pending ? <Icon icon={iconAfter} /> : null}
    </button>
  );
});

export interface ButtonLinkProps extends Omit<LinkProps, 'className'>, ButtonVisualProps {
  className?: string;
}

/** A react-router link styled as a button (navigation, not actions). */
export const ButtonLink = forwardRef<HTMLAnchorElement, ButtonLinkProps>(function ButtonLink(
  { variant = 'secondary', icon, iconAfter, block, inline, className, children, ...rest },
  ref,
) {
  return (
    <Link ref={ref} className={buttonClassName(variant, { block, inline, iconOnly: !children && Boolean(icon) }, className)} {...rest}>
      {icon ? <Icon icon={icon} /> : null}
      {children}
      {iconAfter ? <Icon icon={iconAfter} /> : null}
    </Link>
  );
});

export interface ButtonAnchorProps extends AnchorHTMLAttributes<HTMLAnchorElement>, ButtonVisualProps {}

/** A plain anchor styled as a button, for external links and file downloads. */
export const ButtonAnchor = forwardRef<HTMLAnchorElement, ButtonAnchorProps>(function ButtonAnchor(
  { variant = 'secondary', icon, iconAfter, block, inline, className, children, ...rest },
  ref,
) {
  return (
    <a ref={ref} className={buttonClassName(variant, { block, inline, iconOnly: !children && Boolean(icon) }, className)} {...rest}>
      {icon ? <Icon icon={icon} /> : null}
      {children}
      {iconAfter ? <Icon icon={iconAfter} /> : null}
    </a>
  );
});

export interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label' | 'children'> {
  /** Accessible name (required: the button has no visible text). */
  label: string;
  icon: IconComponent;
  /** `ghost` is the borderless 36 px button; `outline` is the prototype `.btn` with an icon only. */
  appearance?: 'ghost' | 'outline';
  size?: 'md' | 'sm';
  /** Ghost button on the dark sidebar. */
  onDark?: boolean;
  /** Optional decoration such as an unread dot. */
  children?: ReactNode;
}

/** Icon-only button with an aria-label and a 48 px hit area. */
export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { label, icon, appearance = 'ghost', size = 'md', onDark, className, type = 'button', children, ...rest },
  ref,
) {
  const classes =
    appearance === 'outline'
      ? buttonClassName('secondary', { iconOnly: true }, className)
      : cn('iconbtn', size === 'sm' && 'sm', onDark && 'on-dark', className);
  return (
    <button ref={ref} type={type} aria-label={label} className={classes} {...rest}>
      <Icon icon={icon} />
      {children}
    </button>
  );
});
