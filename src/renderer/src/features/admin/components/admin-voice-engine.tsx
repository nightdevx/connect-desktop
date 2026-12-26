import { useQuery } from "@tanstack/react-query";
import { Modal, Select, Switch } from "antd";
import { CustomerServiceOutlined } from "@ant-design/icons";
import type { SesMotorSettings } from "@shared/auth-contracts";
import { MODAL_WIDTH, ModalHeading } from "@/ui/modal-heading";
import adminService from "../services/admin-service";
import { opensToEveryone } from "../voice-rows";
import { useAdminGuilds } from "./admin-guilds";
import { AdminSection } from "./admin-primitives";

// shortcut: the pickers offer the first 200 rooms and accounts, search the
// server as one types when there are more.
const PAGE = { limit: 200 };

const byLabel = (a: { label: string }, b: { label: string }) => a.label.localeCompare(b.label, "tr");

/** Who uses the own voice server. Saved per change like the rest of the page. */
export default function AdminVoiceEngine({
  value,
  saving,
  onChange,
}: {
  value: SesMotorSettings;
  saving: boolean;
  onChange: (patch: Partial<SesMotorSettings>) => void;
}) {
  const [modal, modalHolder] = Modal.useModal();
  const guilds = useAdminGuilds();
  const rooms = useQuery({
    queryKey: ["admin-voice-engine", "rooms"],
    queryFn: () => adminService.listLobbies({ ...PAGE, kind: "voice" }),
    staleTime: 15_000,
  });
  const users = useQuery({
    queryKey: ["admin-voice-engine", "users"],
    queryFn: () => adminService.listUsers(PAGE),
    staleTime: 15_000,
  });

  // An empty list limits nothing, so taking the last name out of a trial would
  // silently open it to the whole platform.
  const change = (patch: Partial<SesMotorSettings>): void => {
    if (!opensToEveryone(value, patch)) {
      return onChange(patch);
    }
    modal.confirm({
      rootClassName: "ct-modal",
      width: MODAL_WIDTH.m,
      icon: null,
      title: (
        <ModalHeading
          icon={<CustomerServiceOutlined />}
          title="Ses motoru herkese açılsın mı?"
          description="Sunucu, oda ve kişi seçili değil; motoru destekleyen bütün odalar geçer."
        />
      ),
      okText: "Herkese aç",
      cancelText: "Vazgeç",
      onOk: () => onChange(patch),
    });
  };

  // The two room lists add up, so "all" is only true while both are empty.
  const noRooms = value.guildIds.length + value.lobbyIds.length === 0 ? "Hepsi" : "Seçilmedi";
  const guildRows = guilds.data?.guilds ?? [];
  const guildNames = new Map(guildRows.map((guild) => [guild.id, guild.name]));
  const lists = [
    {
      key: "guildIds",
      title: "Sunucular",
      hint: "Sunucu ve oda seçilmezse bütün odalar geçer. Seçilirse yalnız seçilenler.",
      options: guildRows
        .filter((guild) => !guild.deletedAt)
        .map((guild) => ({ value: guild.id, label: guild.name })),
      placeholder: noRooms,
      query: guilds,
    },
    {
      key: "lobbyIds",
      title: "Odalar",
      hint: "Tek tek oda seçmek için.",
      options: (rooms.data?.lobbies ?? []).map(({ lobby }) => {
        const guild = guildNames.get(lobby.guildId ?? "");
        return { value: lobby.id, label: guild ? `${lobby.name} (${guild})` : lobby.name };
      }),
      placeholder: noRooms,
      query: rooms,
    },
    {
      key: "userIds",
      title: "Kişiler",
      hint: "Boşsa herkes. Seçilirse odadaki herkes, aramada iki taraf da listede olmalı.",
      options: (users.data?.users ?? []).map((user) => ({
        value: user.id,
        label: user.displayName ? `${user.displayName} (${user.username})` : user.username,
      })),
      placeholder: "Herkes",
      query: users,
    },
  ] as const;

  return (
    <AdminSection
      title="Ses motoru"
      description="Sesi LiveKit yerine kendi ses sunucumuzdan taşır."
      icon={<CustomerServiceOutlined />}
      flush
    >
      <div className="ct-settings-card">
        <div className="ct-settings-row">
          <div className="ct-settings-row-text">
            <strong>Odalarda kullan</strong>
            <span>
              Kapatılınca odalar birkaç saniyede LiveKit'e döner, konuşma sürer. Kendi ayarında motoru
              açık olan odalar motorda kalır.
            </span>
          </div>
          <Switch
            aria-label="Ses motorunu odalarda kullan"
            checked={value.enabled}
            disabled={saving}
            onChange={(enabled) => change({ enabled })}
          />
        </div>
        <div className="ct-settings-row">
          <div className="ct-settings-row-text">
            <strong>Aramalarda kullan</strong>
            <span>Bire bir aramalar da motordan gider. Üstteki anahtar kapalıyken etkisizdir.</span>
          </div>
          <Switch
            aria-label="Ses motorunu aramalarda kullan"
            checked={value.calls}
            disabled={saving || !value.enabled}
            onChange={(calls) => change({ calls })}
          />
        </div>
        {lists.map((list) => (
          <div key={list.key} className="ct-settings-row">
            <div className="ct-settings-row-text">
              <strong>{list.title}</strong>
              <span>{list.query.isError ? "Liste yüklenemedi; seçili olanlar geçerli." : list.hint}</span>
            </div>
            <Select
              mode="multiple"
              aria-label={list.title}
              className="ct-admin-setting-select"
              placeholder={list.placeholder}
              value={value[list.key]}
              disabled={saving}
              loading={list.query.isLoading}
              optionFilterProp="label"
              maxTagCount="responsive"
              options={[...list.options].sort(byLabel)}
              onChange={(ids: string[]) => change({ [list.key]: ids })}
            />
          </div>
        ))}
      </div>
      {modalHolder}
    </AdminSection>
  );
}
