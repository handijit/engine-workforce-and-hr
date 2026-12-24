import type { ProgramBridge } from "@handijitcom/app-kit";
import {
  BackupSettings,
  ExportSettings,
  ImportSettings,
  LICENSE_SECTION,
  LicenseSettingsSection,
  SampleSettings,
  useCompanySettings,
  useDocumentChoiceSettings,
} from "@handijitcom/app-kit/program-react";
import { SettingsPage, useNavigation } from "@handijitcom/app-kit/react";
import type { SettingsSectionId } from "@handijitcom/app-kit/react";
import { ALL_RECORDS, isImported } from "@handijitcom/engine-workforce-and-hr";
import type { FC } from "react";

import type { Route } from "../routes";
import { useDeviceSettings } from "./settings-sections";

type SettingsScreenProps = {
  readonly bridge: ProgramBridge;
  readonly section?: SettingsSectionId;
};

const HAS_IMPORT = ALL_RECORDS.some(isImported);

const SAMPLE_WORDS = {
  answer:
    "Yalnız örnek kayıtlar silinir. Sizin girdikleriniz kalır; bir kaydınız örnek bir personele, departmana, düzene ya da okuyucuya bağlıysa o da kalır.",
};

/** Ayarlar (TASARIM section 3): the program's own sections; records and rules are on their pages. */
const SettingsScreen: FC<SettingsScreenProps> = ({
  bridge,
  section = "company",
}) => {
  const navigation = useNavigation<Route>();
  const company = useCompanySettings();
  const documents = useDocumentChoiceSettings();
  const devices = useDeviceSettings();
  return (
    <SettingsPage
      sections={[
        { id: "company", ...company },
        { id: "documents", ...documents },
        {
          id: "devices",
          description:
            "Terminalin dosyasını siz alırsınız ya da program klasörü izler; giriş ekranı bu bilgisayardır.",
          ...devices,
        },
        {
          id: "transfer",
          content: (
            <>
              {HAS_IMPORT && (
                <ImportSettings
                  onStart={() => navigation.navigate({ view: "import" })}
                />
              )}
              <ExportSettings />
            </>
          ),
        },
        { id: "sample", content: <SampleSettings texts={SAMPLE_WORDS} /> },
        {
          id: "backup",
          content: <BackupSettings bridge={bridge} />,
        },
        {
          id: LICENSE_SECTION,
          content: <LicenseSettingsSection />,
        },
      ]}
      current={section}
      onSelect={(next) =>
        navigation.replace({ view: "settings", section: next })
      }
    />
  );
};

export { SettingsScreen };
