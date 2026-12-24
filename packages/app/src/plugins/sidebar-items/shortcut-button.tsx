import type { ComponentProps } from "react";
import { Text } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { SidebarItemPresentation } from "./frame";

export function SidebarShortcutButton({
  presentation,
  icon,
  active,
  onPress,
  testID,
}: {
  presentation: Exclude<SidebarItemPresentation, string>;
  icon: ComponentProps<typeof Button>["leftIcon"];
  active?: boolean;
  onPress: () => void;
  testID: string;
}) {
  return (
    <Tooltip delayDuration={300} enabledOnDesktop enabledOnMobile={false}>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          leftIcon={icon}
          style={[styles.button, presentation.pill && styles.pill, active && styles.active]}
          textStyle={styles.label}
          accessibilityLabel={presentation.tooltip}
          aria-selected={active}
          onPress={onPress}
          testID={testID}
          numberOfLines={1}
        >
          {presentation.buttonLabel}
        </Button>
      </TooltipTrigger>
      <TooltipContent side="bottom">
        <Text style={styles.tooltip}>{presentation.tooltip}</Text>
      </TooltipContent>
    </Tooltip>
  );
}

const styles = StyleSheet.create((theme) => ({
  button: { paddingHorizontal: theme.spacing[2], minWidth: 0, flexShrink: 1 },
  pill: { borderRadius: 999, backgroundColor: theme.colors.surfaceSidebarHover },
  active: { backgroundColor: theme.colors.surfaceSidebarSelected },
  label: { flexShrink: 1, fontSize: theme.fontSize.base, color: theme.colors.foreground },
  tooltip: { fontSize: theme.fontSize.sm, color: theme.colors.foreground },
}));
