import { radius } from '@solecheck/design/tokens';
import { View } from 'react-native';
import { Photo } from '../../ui/Photo';
import { useColors } from '../../ui/theme';
import { AngleGlyph } from './AngleGlyph';

const SIZE = 56;

type Props = {
  uri: string | null;
  size?: number;
  /** Not open to everyone, see `Photo`. */
  isPrivate?: boolean;
};

/** A small photo in a row, or a neutral silhouette when there is none (D20). */
export function Thumb({ uri, size = SIZE, isPrivate = false }: Props) {
  const colors = useColors();
  if (uri !== null) {
    return (
      <View style={{ width: size }}>
        <Photo uri={uri} aspectRatio={1} rounded="md" isPrivate={isPrivate} />
      </View>
    );
  }
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: radius.md,
        backgroundColor: colors.bg.photo,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <AngleGlyph angle="side" width={size * 0.7} color={colors.text.tertiary} />
    </View>
  );
}
