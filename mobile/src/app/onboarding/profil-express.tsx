import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { ActivityIndicator, Alert, Pressable, Text, TextInput, View } from 'react-native';

import BandeauOnboarding from '@/components/BandeauOnboarding';
import { useAuth } from '@/context/AuthContext';
import { supabase } from '@/lib/supabase';
import { useEcranCompact } from '@/lib/ecranCompact';

// Onboarding — Profil express (visiteur), maquette « Onboarding — Profil express ».
export default function OnboardingProfilExpressScreen() {
  const router = useRouter();
  const compact = useEcranCompact();
  const { user, profile } = useAuth();
  const connu = (profile?.full_name as string | undefined) ?? '';
  const [prenom, setPrenom] = useState(connu.split(' ')[0] ?? '');
  const [nom, setNom] = useState(connu.split(' ').slice(1).join(' '));
  const [enregistrement, setEnregistrement] = useState(false);

  async function continuer() {
    if (!user?.id) return;
    if (!prenom.trim() || !nom.trim()) {
      Alert.alert('Informations manquantes', 'Le prénom et le nom sont obligatoires.');
      return;
    }
    setEnregistrement(true);
    try {
      const { error } = await supabase
        .from('profiles')
        .update({ full_name: `${prenom.trim()} ${nom.trim()}`.trim(), onboarding_done: true, updated_at: new Date().toISOString() })
        .eq('id', user.id);
      if (error) throw new Error(error.message);
      router.replace('/marketplace');
    } catch (e) {
      Alert.alert('Erreur', e instanceof Error ? e.message : "Impossible d'enregistrer votre profil.");
    } finally {
      setEnregistrement(false);
    }
  }

  const champ = { height: 58, borderRadius: 14, borderWidth: 1.5, borderColor: '#0B3D2A', backgroundColor: '#fff', paddingHorizontal: 20, fontSize: 16, color: '#1A1A1A', outlineStyle: 'none' } as object;

  return (
    <BandeauOnboarding image={require('../../../assets/images/onboarding/onboarding-express-v2.jpg')} centrage={30} retour>
      <Text className={`text-[24px] font-bold text-[#111] text-center${compact ? ' mb-3' : ''}`}>Profil express</Text>
      {!compact ? <Text className="text-[14.5px] text-center mt-2 mb-4" style={{ color: 'rgba(0,0,0,0.5)' }}>Juste votre nom pour commencer vos achats.</Text> : null}

      <Text className="text-[13.5px] font-black text-[#111] mb-1.5">Prénom</Text>
      <TextInput value={prenom} onChangeText={setPrenom} placeholder="Votre prénom" placeholderTextColor="rgba(0,0,0,0.35)" style={champ} />
      <Text className="text-[13.5px] font-black text-[#111] mt-4 mb-1.5">Nom</Text>
      <TextInput value={nom} onChangeText={setNom} placeholder="Votre nom" placeholderTextColor="rgba(0,0,0,0.35)" style={champ} />
      {/* Même forme que les champs (58 px, coins 14), en vert plein pour bien se voir. */}
      <Pressable
        onPress={continuer}
        disabled={enregistrement}
        accessibilityRole="button"
        className="flex-row items-center justify-center gap-3 mt-5"
        style={{ height: 58, borderRadius: 14, backgroundColor: '#10B981', opacity: enregistrement ? 0.7 : 1 }}>
        {enregistrement ? (
          <ActivityIndicator color="#fff" />
        ) : (
          <>
            <Ionicons name="cart-outline" size={22} color="#fff" />
            <View>
              <Text className="text-[16px] font-black text-white">Accéder à la marketplace</Text>
              {!compact ? <Text className="text-[12px] text-white/85">Découvrir et acheter des articles</Text> : null}
            </View>
          </>
        )}
      </Pressable>
    </BandeauOnboarding>
  );
}
