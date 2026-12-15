import * as Select from "@radix-ui/react-select";
import {
  Check,
  ChevronsUpDown,
  ChevronDown,
  ChevronUp,
  type LucideIcon,
} from "lucide-react";

type Option = [value: string, label: string, icon?: LucideIcon];
type Props = {
  label: string;
  value: string;
  options: Option[];
  onChange: (value: string) => void;
  compact?: boolean;
};

export function Choice({ label, value, options, onChange, compact }: Props) {
  return (
    <Select.Root value={value} onValueChange={onChange}>
      <Select.Trigger
        aria-label={label}
        className={compact ? "choice compact" : "choice"}
      >
        <Select.Value />
        <Select.Icon asChild>
          <ChevronsUpDown className="choice-arrows" />
        </Select.Icon>
      </Select.Trigger>
      <Select.Portal>
        <Select.Content
          className="choices"
          position="popper"
          align="end"
          sideOffset={5}
          collisionPadding={12}
          hideWhenDetached
        >
          <Select.ScrollUpButton className="scroll-choice">
            <ChevronUp />
          </Select.ScrollUpButton>
          <Select.Viewport className="choices-view">
            {options.map(([key, text, Icon]) => (
              <Select.Item
                value={key}
                textValue={text}
                key={key}
                data-value={key}
                className="choice-item"
              >
                <Select.ItemIndicator className="tick">
                  <Check />
                </Select.ItemIndicator>
                {Icon && <Icon aria-hidden />}
                <Select.ItemText>{text}</Select.ItemText>
              </Select.Item>
            ))}
          </Select.Viewport>
          <Select.ScrollDownButton className="scroll-choice">
            <ChevronDown />
          </Select.ScrollDownButton>
        </Select.Content>
      </Select.Portal>
    </Select.Root>
  );
}
