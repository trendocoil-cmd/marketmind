import { LegalDoc, legalMetadata } from "../legal-doc";

export const generateMetadata = () => legalMetadata("dataDeletion");

export default function Page() {
  return <LegalDoc docKey="dataDeletion" />;
}
