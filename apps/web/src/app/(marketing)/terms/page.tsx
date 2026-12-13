import { LegalDoc, legalMetadata } from "../legal-doc";

export const generateMetadata = () => legalMetadata("terms");

export default function Page() {
  return <LegalDoc docKey="terms" />;
}
