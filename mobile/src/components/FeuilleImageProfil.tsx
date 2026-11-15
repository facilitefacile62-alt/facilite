import { Ionicons } from '@expo/vector-icons';
import { ActivityIndicator, Modal, Pressable, Text, View } from 'react-native';

// Feuille « couverture » ou « photo de profil » du profil Locaux : choisir dans la galerie, prendre une photo (avec recadrage avant l'enregistrement), ou retirer l'image.
type Props = {
  visible: boolean;
  titre: string;
  enCours: boolean;
  onFermer: () => void;
  onGalerie: () => void;
  onCamera: () => void;
  /** Absent : pas de ligne « Retirer » (rien à retirer). */
  onRetirer?: () => void;
};

function Ligne({ icone, titre, onPress, danger }: { icone: keyof typeof Ionicons.glyphMap; titre: string; onPress: () => void; danger?: boolean }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" className="flex-row items-center gap-3 bg-white rounded-2xl px-4" style={{ height: 54, marginTop: 8 }}>
      <Ionicons name={icone} size={20} color={danger ? '#B91C1C' : '#1A1A1A'} />
      <Text className="text-[15px] font-bold" style={{ color: danger ? '#B91C1C' : '#1A1A1A' }}>
        {titre}
      </Text>
    </Pressable>
  );
}

export default function FeuilleImageProfil({ visible, titre, enCours, onFermer, onGalerie, onCamera, onRetirer }: Props) {
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onFermer}>
      <Pressable onPress={onFermer} className="flex-1" style={{ backgroundColor: 'rgba(0,0,0,0.45)' }} accessibilityLabel="Fermer" />
      <View style={{ backgroundColor: '#F2F0EA', borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, paddingBottom: 32 }}>
        <View className="flex-row items-center justify-between">
          <Text className="text-[20px] font-black text-[#111]">{titre}</Text>
          <Pressable onPress={onFermer} hitSlop={10} accessibilityLabel="Fermer">
            <Ionicons name="close" size={24} color="#111" />
          </Pressable>
        </View>
        {enCours ? (
          <View className="items-center py-8">
            <ActivityIndicator color="#10B981" />
          </View>
        ) : (
          <>
            <Ligne icone="images-outline" titre="Choisir dans la galerie" onPress={onGalerie} />
            <Ligne icone="camera-outline" titre="Prendre une photo" onPress={onCamera} />
            {onRetirer ? <Ligne icone="trash-outline" titre="Retirer l’image" onPress={onRetirer} danger /> : null}
          </>
        )}
      </View>
    </Modal>
  );
}
