import { contientSansAccent } from '@/lib/texte';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Pressable, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import EcrireEmailPage from '@/components/EcrireEmailPage';
import FaciliteHeader from '@/components/FaciliteHeader';
import { IconPoints, IconRecherche } from '@/components/facilite-icons';
import { useAuth } from '@/context/AuthContext';
import { resolveSupportConversation } from '@/lib/messages';
import { useConversationsReelles, type ConversationReelle } from '@/lib/useConversationsReelles';
import { useT } from '@/lib/i18n';

// Reproduction de design_handoff_facilite/pages/05-messages.html. La ligne
// "Support RH Facilité" est fixe dans le design (pas un élément de
// `conversations`) ; le `sc-for` du handoff correspond à useConversationsReelles.
// Pilules "Toutes" / "Non lues" réellement câblées (is_read côté messages) ;
// "Offres" / "Support" / "Stages" nécessiteraient une catégorisation qui
// n'existe pas encore au niveau conversation — affichées pour la fidélité
// visuelle, elles signalent honnêtement que le filtre arrive plus tard
// plutôt que de le simuler.
type FiltrePuce = 'toutes' | 'non_lues' | 'offres' | 'support' | 'stages';

const PUCES: { id: FiltrePuce; label: string; cablee: boolean }[] = [
  { id: 'toutes', label: 'Toutes', cablee: true },
  { id: 'non_lues', label: 'Non lues', cablee: true },
  { id: 'offres', label: 'Offres', cablee: false },
  { id: 'support', label: 'Support', cablee: false },
  { id: 'stages', label: 'Stages', cablee: false },
];

export default function MessagesScreen() {
  const t = useT();
  const { user, isAdmin } = useAuth();
  const router = useRouter();
  const conversations = useConversationsReelles(user?.id, isAdmin);
  const [recherche, setRecherche] = useState('');
  const [puceActive, setPuceActive] = useState<FiltrePuce>('toutes');
  const [ouvertureSupportEnCours, setOuvertureSupportEnCours] = useState(false);
  // « Écrire » ouvre la page e-mail À L'INTÉRIEUR de la messagerie (la barre du bas reste visible) ; le bouton
  // « + » de Facilité l'ouvre aussi, par ?ecrire=1. Un nouvel appui sur ce bouton change le paramètre : on suit.
  const { ecrire } = useLocalSearchParams<{ ecrire?: string }>();
  const [ecrireOuvert, setEcrireOuvert] = useState(ecrire === '1');
  const [ecrireVu, setEcrireVu] = useState(ecrire);
  if (ecrire !== ecrireVu) {
    setEcrireVu(ecrire);
    if (ecrire === '1') setEcrireOuvert(true);
  }
  const fermerEcrire = () => {
    setEcrireOuvert(false);
    if (ecrire) router.setParams({ ecrire: undefined });
  };

  const conversationsFiltrees = useMemo(() => {
    if (!conversations) return null;
    let liste = conversations;
    if (puceActive === 'non_lues') liste = liste.filter((c) => c.nonLue);
    if (recherche.trim()) {
      const q = recherche.trim();
      liste = liste.filter((c) => contientSansAccent(c.name, q) || contientSansAccent(c.lastText, q));
    }
    return liste;
  }, [conversations, puceActive, recherche]);

  // La ligne "Support RH Facilité" est fixe (pas une vraie conversation) —
  // resolveSupportConversation (déjà utilisée côté web) retrouve ou crée la
  // conversation avec un compte admin avant de naviguer, pour qu'un vrai
  // destinataire existe dès le premier message envoyé.
  async function ouvrirSupport() {
    if (!user?.id || ouvertureSupportEnCours) return;
    setOuvertureSupportEnCours(true);
    try {
      const resolu = await resolveSupportConversation(user.id);
      if (resolu) {
        router.push(`/chat/${resolu.conversationId}`);
      } else {
        Alert.alert('Support RH Facilité', "Impossible d'ouvrir la discussion pour le moment.");
      }
    } finally {
      setOuvertureSupportEnCours(false);
    }
  }

  function ouvrirConversation(conversation: ConversationReelle) {
    router.push(`/chat/${conversation.id}`);
  }

  if (ecrireOuvert) return <EcrireEmailPage onFermer={fermerEcrire} />;

  return (
    <View className="flex-1 bg-[#F2F0EA]">
      <SafeAreaView className="flex-1" edges={['top']}>
        <FaciliteHeader />

        <View className="flex-row items-center justify-between px-4 pt-4 pb-1">
          <View className="flex-row items-center gap-2">
            <Text className="text-[19px] font-extrabold text-[#1A1A1A]">{t('Discussions')}</Text>
            <View className="bg-emerald-500 rounded-full px-2 py-0.5">
              <Text className="text-white text-[11px] font-bold">
                {conversations ? conversations.length + 1 : 1}
              </Text>
            </View>
          </View>
          <View className="flex-row items-center gap-3">
            {/* « Écrire » : pilule bleu clair, à la place de l'ancien petit crayon (maquette 17) */}
            <Pressable
              onPress={() => setEcrireOuvert(true)}
              accessibilityRole="button"
              accessibilityLabel="Écrire un e-mail"
              className="flex-row items-center gap-2"
              style={{ height: 44, paddingHorizontal: 20, borderRadius: 14, backgroundColor: '#C2E7FF', boxShadow: '0 3px 8px rgba(0,29,53,0.12)' }}>
              <Ionicons name="create-outline" size={17} color="#001D35" />
              <Text className="text-[15px] font-black" style={{ color: '#001D35' }}>{t('Écrire')}</Text>
            </Pressable>
            <Pressable onPress={() => Alert.alert('Options', 'Bientôt disponible.')} hitSlop={10}>
              <IconPoints />
            </Pressable>
          </View>
        </View>

        <View className="px-4 pt-3 pb-2.5">
          <View className="flex-row items-center gap-2.5 bg-white border border-black/[0.08] rounded-full px-4 py-2.5">
            <IconRecherche size={16} color="rgba(0,0,0,0.4)" strokeWidth={1.8} />
            <TextInput
              value={recherche}
              onChangeText={setRecherche}
              placeholder={t('Rechercher ou démarrer une discussion...')}
              placeholderTextColor="rgba(0,0,0,0.4)"
              className="flex-1 text-[13px] text-[#1A1A1A]"
            />
          </View>
        </View>

        <View className="flex-row flex-wrap gap-2 px-4 pb-3.5">
          {PUCES.map((puce) => (
            <Pressable
              key={puce.id}
              onPress={() =>
                puce.cablee
                  ? setPuceActive(puce.id)
                  : Alert.alert(puce.label, 'Ce filtre arrive dans une prochaine mise à jour.')
              }
              className={`px-4 py-2 rounded-full ${
                puceActive === puce.id ? 'bg-[#1A1A1A]' : 'bg-white border border-black/10'
              }`}>
              <Text
                className={`text-[12.5px] ${puceActive === puce.id ? 'font-bold text-white' : 'font-semibold text-[#1A1A1A]'}`}>
                {t(puce.label)}
              </Text>
            </Pressable>
          ))}
        </View>

        {conversationsFiltrees === null ? (
          <View className="flex-1 items-center justify-center">
            <ActivityIndicator color="#2563EB" />
          </View>
        ) : (
          <FlatList
            data={conversationsFiltrees}
            keyExtractor={(item) => item.id}
            className="border-t border-black/[0.06]"
            ListHeaderComponent={
              puceActive === 'toutes' || puceActive === 'non_lues' ? (
                <Pressable
                  onPress={ouvrirSupport}
                  className="flex-row gap-3 items-center px-4 py-3.5 border-b border-black/[0.06]">
                  <View className="w-[46px] h-[46px] rounded-full bg-[#e8f8f1] border-[1.5px] border-emerald-500 items-center justify-center">
                    <Ionicons name="shield-outline" size={22} color="#10B981" />
                    <View className="absolute bottom-0.5 right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-500 border-2 border-[#F2F0EA]" />
                  </View>
                  <View className="flex-1">
                    <Text className="text-[14.5px] font-bold text-[#1A1A1A]">Support RH Facilité 📌</Text>
                    <Text className="text-[12.5px] text-black/45 mt-0.5" numberOfLines={1}>
                      🔗 Disponible 24/7 pour vos CV et démarches
                    </Text>
                  </View>
                  <Text className="text-[11.5px] font-semibold text-emerald-500">{t('Disponible')}</Text>
                </Pressable>
              ) : null
            }
            ListEmptyComponent={
              <Text className="text-[12.5px] text-black/40 font-medium text-center mt-10">
                {t("Aucune discussion pour l'instant.")}
              </Text>
            }
            renderItem={({ item }) => <LigneConversation conversation={item} onPress={() => ouvrirConversation(item)} />}
          />
        )}
      </SafeAreaView>
    </View>
  );
}

function LigneConversation({ conversation, onPress }: { conversation: ConversationReelle; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} className="flex-row gap-3 items-center px-4 py-3.5 border-b border-black/[0.06]">
      <View className="w-[46px] h-[46px] rounded-full bg-emerald-500 items-center justify-center">
        <Text className="text-white font-bold text-[15px]">{conversation.avatarLetter}</Text>
      </View>
      <View className="flex-1">
        <Text className="text-[14.5px] font-bold text-[#1A1A1A]" numberOfLines={1}>
          {conversation.name}
        </Text>
        <Text className="text-[12.5px] text-black/45 mt-0.5" numberOfLines={1}>
          ✅✅ {conversation.lastText}
        </Text>
      </View>
      <View className="items-end gap-1">
        <Text className="text-[11.5px] text-black/35">{conversation.time}</Text>
        {conversation.nonLue && <View className="w-2 h-2 rounded-full bg-blue-600" />}
      </View>
    </Pressable>
  );
}
