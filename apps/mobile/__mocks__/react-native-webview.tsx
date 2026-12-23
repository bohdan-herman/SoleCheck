import { View, type ViewProps } from 'react-native';

// A native view: tests read its props and send the messages of its page.
export function WebView(props: ViewProps) {
  return <View {...props} />;
}
