import { contientTousLesMots } from '@/lib/texte';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { FlatList, Pressable, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Circle, Line, Path } from 'react-native-svg';

import FaciliteHeader from '@/components/FaciliteHeader';
import { SPONTANEOUS_COMPANIES, type EntrepriseSpontanee } from '@/lib/spontaneousData';

// Reproduction de design_handoff_facilite/pages/10-candidature-spontanee.html.
// La rangée de 6 icônes du mock (identique sur tous les écrans du handoff)
// est retirée comme partout ailleurs dans l'app : barre d'onglets + retour
// suffisent (voir FaciliteHeader.tsx). "Toutes les entreprises (178)" /
// "Stations-Services (26)" et le compteur sous la recherche sont de vrais
// décomptes calculés sur SPONTANEOUS_COMPANIES, pas les nombres du mock
// recopiés en dur. "Stations-Services" filtre par correspondance texte
// (domaine/description/pôles/nom) plutôt qu'une colonne catégorie
// dédiée, qui n'existe pas dans ces données. L'encadré bleu « emplois de
// journalier » et son bouton (sans écran derrière lui) sont retirés le
// 14/11/2026, leur texte ira dans la page d'aide. Bouton micro (assistant vocal) retiré le 13/09/2026,
// en miroir du mockup HTML corrigé (n'était présent que sur l'écran
// Accueil dans le design d'origine).
type Filtre = 'toutes' | 'stations';

function estStation(e: EntrepriseSpontanee) {
  const texte = `${e.company} ${e.domains} ${e.description} ${e.poles.join(' ')}`.toLowerCase();
  return texte.includes('station');
}

const STATIONS = SPONTANEOUS_COMPANIES.filter(estStation);

export default function CandidatureSpontaneeScreen() {
  const router = useRouter();
  // Sous 412 px de large, les deux filtres prennent des libellés courts pour tenir côte à côte sur UNE ligne.
  const { width: largeurEcran } = useWindowDimensions();
  const libellesCourts = largeurEcran < 412;
  const [filtre, setFiltre] = useState<Filtre>('toutes');
  const [recherche, setRecherche] = useState('');

  const listeAffichee = useMemo(() => {
    const base = filtre === 'stations' ? STATIONS : SPONTANEOUS_COMPANIES;
    const requete = recherche.trim();
    if (!requete) return base;
    return base.filter((e) => contientTousLesMots(`${e.company} ${e.domains}`, requete));
  }, [filtre, recherche]);

  return (
    <View className="flex-1 bg-[#F2F0EA]">
      <SafeAreaView className="flex-1" edges={['top']}>
        <FaciliteHeader />

        <FlatList
          data={listeAffichee}
          keyExtractor={(item) => item.id}
          contentContainerClassName="px-3 pt-3 pb-8"
          showsVerticalScrollIndicator={false}
          ItemSeparatorComponent={() => <View className="h-2.5" />}
          ListHeaderComponent={
            <View className="mb-3">
              <LinearGradient colors={['#0d3b34', '#0f4f42']} style={{ borderRadius: 16, paddingVertical: 14, paddingHorizontal: 16 }}>
                {/* Titre seul (demande du 14/11/2026) : sur-titre et phrase d'explication retirés, leur texte ira dans la page d'aide. */}
                <Text className="text-white text-[17px] font-extrabold leading-[22px]">
                  Répertoire Officiel des Entreprises
                </Text>
              </LinearGradient>

              <View className="flex-row flex-wrap gap-2 mt-3">
                <Pressable
                  onPress={() => setFiltre('toutes')}
                  className={`rounded-full px-3 py-2 ${filtre === 'toutes' ? 'bg-[#1A1A1A]' : 'bg-white border border-black/10'}`}>
                  <Text className={`text-[11.5px] font-bold ${filtre === 'toutes' ? 'text-white' : 'text-black/60'}`}>
                    {libellesCourts ? 'Toutes' : 'Toutes les entreprises'} ({SPONTANEOUS_COMPANIES.length})
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => setFiltre('stations')}
                  className={`rounded-full px-3 py-2 ${filtre === 'stations' ? 'bg-[#1A1A1A]' : 'bg-white border border-black/10'}`}>
                  <Text className={`text-[11.5px] font-bold ${filtre === 'stations' ? 'text-white' : 'text-black/60'}`}>
                    ⛽ {libellesCourts ? 'Stations' : 'Stations-Services'} ({STATIONS.length})
                  </Text>
                </Pressable>
              </View>

              <View className="flex-row items-center gap-2 bg-white border border-black/[0.08] rounded-full px-3.5 py-2 mt-2.5">
                <Svg width={14} height={14} viewBox="0 0 24 24" fill="none">
                  <Circle cx={10.5} cy={10.5} r={6.5} stroke="rgba(0,0,0,0.4)" strokeWidth={1.8} />
                  <Line x1={15.5} y1={15.5} x2={20.5} y2={20.5} stroke="rgba(0,0,0,0.4)" strokeWidth={1.8} strokeLinecap="round" />
                </Svg>
                <TextInput
                  value={recherche}
                  onChangeText={setRecherche}
                  placeholder={largeurEcran < 360 ? 'Rechercher une entreprise' : 'Rechercher une entreprise ou un domaine'}
                  placeholderTextColor="rgba(0,0,0,0.35)"
                  className="flex-1 text-[12px] text-[#1A1A1A]"
                />
              </View>

              <Text className="text-center text-[10px] font-bold tracking-wide text-black/40 mt-2">
                {listeAffichee.length} ENTREPRISE{listeAffichee.length > 1 ? 'S' : ''} RÉPERTORIÉE
                {listeAffichee.length > 1 ? 'S' : ''}
              </Text>
            </View>
          }
          ListEmptyComponent={
            <Text className="text-center py-8 text-[11.5px] text-black/40 font-medium">
              Aucune entreprise ne correspond à cette recherche.
            </Text>
          }
          renderItem={({ item }) => <CarteEntreprise entreprise={item} />}
        />
      </SafeAreaView>
    </View>
  );
}

function CarteEntreprise({ entreprise }: { entreprise: EntrepriseSpontanee }) {
  const router = useRouter();
  return (
    <Pressable
      onPress={() => router.push(`/entreprise/${entreprise.slug}`)}
      className="bg-white rounded-2xl overflow-hidden shadow-xs">
      <View className="h-[90px] relative overflow-hidden">
        {entreprise.image_url ? (
          <Image
            source={{ uri: entreprise.image_url }}
            alt={entreprise.company}
            contentFit={entreprise.logo ? 'contain' : 'cover'}
            className="w-full h-full"
            style={entreprise.logo ? { backgroundColor: '#fff' } : undefined}
          />
        ) : (
          <LinearGradient
            colors={['#dce8f5', '#cdddef', '#dce8f5']}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={{ width: '100%', height: '100%' }}
          />
        )}
        <View className="absolute top-2 right-2 bg-white rounded-full px-2 py-0.5">
          <Text className="text-[10px] font-bold text-[#2563EB]">
            {entreprise.contactType === 'url' ? '🌐 Lien Web' : '✉️ Email'}
          </Text>
        </View>
      </View>
      <View className="px-3 py-2.5">
        <Text className="text-[13.5px] font-extrabold text-[#1A1A1A]" numberOfLines={1}>
          {entreprise.company}
        </Text>
        <Text className="text-[11px] text-black/50 mt-0.5" numberOfLines={2}>
          {entreprise.domains}
        </Text>
      </View>
    </Pressable>
  );
}
