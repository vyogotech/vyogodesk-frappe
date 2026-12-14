import React from 'react';
import { useParams } from 'react-router-dom';
import { ReportRunner } from '../components/reports/ReportRunner';
import { ExtensionErrorBoundary } from '../core/registry/ExtensionErrorBoundary';
import { useReportOverride } from '../hooks/useRegistry';

export const ReportView: React.FC = () => {
  const { reportName } = useParams<{ reportName: string }>();
  const override = useReportOverride(reportName);

  if (!reportName) {
    return <div className="p-8 text-destructive">Report name not specified</div>;
  }

  if (override) {
    const CustomReport = override.component;
    return (
      <ExtensionErrorBoundary
        key={`${override.extensionName}:${reportName}`}
        extensionName={override.extensionName}
      >
        <CustomReport reportName={reportName} />
      </ExtensionErrorBoundary>
    );
  }

  return <ReportRunner key={reportName} reportName={reportName} />;
};

export default ReportView;
