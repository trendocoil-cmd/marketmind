import { LegalDoc, legalMetadata } from "../legal-doc";

export const generateMetadata = () => legalMetadata("privacy");

export default function Page() {
  return <LegalDoc docKey="privacy" />;
}
