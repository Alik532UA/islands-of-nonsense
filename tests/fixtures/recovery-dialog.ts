import { mount } from 'svelte';
import RecoveryDialogFixture from './RecoveryDialogFixture.svelte';

const target = document.getElementById('app');
if (!target) throw new Error('Recovery dialog fixture target missing');
mount(RecoveryDialogFixture, { target });
