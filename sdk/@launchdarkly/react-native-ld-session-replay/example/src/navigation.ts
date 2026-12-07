import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

export type RootStackParamList = {
  Home: undefined;
  CreditCard: undefined;
};

export type RootStackNavigation = NativeStackNavigationProp<RootStackParamList>;
