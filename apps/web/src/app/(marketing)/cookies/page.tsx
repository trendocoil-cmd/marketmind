import { LegalDoc, legalMetadata } from "../legal-doc";

export const generateMetadata = () => legalMetadata("cookies");

export default function Page() {
  return <LegalDoc docKey="cookies" />;
}
