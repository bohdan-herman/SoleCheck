import { useLocalSearchParams } from 'expo-router';
import { ReportScreen } from '../../../src/features/admin/ReportScreen';

/** AD4 Detail hlášení. */
export default function ReportRoute() {
  const { reportId } = useLocalSearchParams<{ reportId: string }>();
  return <ReportScreen reportId={reportId} />;
}
